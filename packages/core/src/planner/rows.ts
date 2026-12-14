import { toWallClockValue, type WallClock } from "../time-zone";
import { resolveAccessor } from "../core/accessor";
import type {
  ColumnDefinition,
  DynamicDefinition,
  GroupDefinition,
  HyperlinkMode,
  PrimitiveCellValue,
  ResolvedExcelTableTotalsRowDefinition,
  ResolvedSchemaRows,
  SchemaContext,
  SchemaDefinition,
  SchemaNode,
} from "../schema/builder";
import { ExcelTableSchemaBuilder, SchemaBuilder } from "../schema/builder";
import type { SummaryDefinition, SummaryRuntime } from "../summary/runtime";
import {
  normalizeValidationInput,
  resolveValidationRule,
  type ResolvedValidationRule,
} from "../validation/types";
import { createSummaryRuntime } from "../summary/runtime";
import { normalizeSummaryInput } from "../summary/builder";
import { withPaddingWidth } from "../styles/padding";
import {
  estimateRowHeight,
  measurePrimitiveValue,
  resolveColumnWidth,
  staticColumnNumFmt,
} from "./metrics";
import type { CellStyle } from "../styles/types";
import { reuseCellStyle } from "../styles/internal";
import { deepMerge } from "../styles/merge";
import { isNumericText } from "../ooxml/ignored-errors";
import { bigintCellValue, formulaCell, getCellPrimitiveValue, type CellData } from "../cell-data";
import { getValueAtPath } from "../core/path";
import {
  imageHeightToPoints,
  imageUrlHeightToPoints,
  imageUrlWidthToColumnWidth,
  imageWidthToColumnWidth,
  resolveImageUrlValue,
  resolveImageValue,
  writeImageFormula,
} from "../image/runtime";
import type {
  ImageColumnOptions,
  ImageSourceValue,
  ImageUrlSourceValue,
  ResolvedImageUrlValue,
  ResolvedImageValue,
} from "../image/types";
import { evaluateFormulaExpr } from "../formula/evaluate";
import { resolveLazyText } from "../text";
import { clipCellDataText } from "../workbook/internal/text-overflow";
import type { TextOverflowPolicy } from "../workbook/internal/limits";
import {
  createFormulaEvaluationContext,
  createReferenceRowsByColumnId,
  createRowSeriesBoundsByColumnId,
  formulaUsesExpandedRefs,
  formulaUsesSeriesAggregate,
  invokeRowTransform,
  resolveCellHyperlink,
  resolveCellNote,
  resolveFormulaCell,
  getTableFormulaExpr,
  compileSingleRowFormula,
  type RowSeriesMode,
} from "./cells";
import type { ResolvedCellNote } from "../notes/types";
import type { WorksheetRowOutline } from "../ooxml/worksheet-parts";
import {
  rowGroupRecordOutline,
  rowGroupRowOutline,
  type PlannedGroupRow,
  type RowGroupLayout,
  type RowGroupMarker,
} from "../row-groups/plan";
import { getDefaultRowHeight } from "./metrics";
import type { FormulaTableResolver } from "../workbook/internal/cross-table";

export interface PlannedHyperlink {
  target: string;
  tooltip?: string;
  style?: CellStyle;
  as?: HyperlinkMode;
}

export interface PlannedImage extends ResolvedImageValue {}
export interface PlannedImageUrl extends ResolvedImageUrlValue {}

export interface ResolvedColumn<T extends object> extends Omit<
  ColumnDefinition<T, any, any, any, any, any, any>,
  "header" | "summary" | "totalsRow" | "validation"
> {
  headerLabel: string;
  groupId?: string;
  groupPath: Array<{ id: string; headerLabel: string }>;
  dynamicPath: string[];
  scopeIds: string[];
  summary?: SummaryDefinition<T, any>[];
  totalsRow?: ResolvedExcelTableTotalsRowDefinition;
  validation?: ResolvedValidationRule<string, string>;
  /** Set when the column's Date values are written in a zone other than UTC. */
  wallClock?: WallClock;
  /** Position of the column in declaration order, which formulas are computed in. */
  declarationIndex?: number;
  /** The schema's `.rows({ style })`, which the column's own style wins over. */
  rowStyle?: NonNullable<ResolvedSchemaRows<T, any>["style"]>;
}

export interface PlannedCell<T extends object> {
  columnId: string;
  value: CellData;
  hyperlink?: PlannedHyperlink;
  image?: PlannedImage;
  note?: ResolvedCellNote;
  sourceRow: T;
  sourceRowIndex: number;
  subRowIndex: number;
}

export interface PlannedPhysicalRow<T extends object> {
  logicalRowIndex: number;
  physicalRowIndex: number;
  logicalRowStartIndex: number;
  logicalRowHeight: number;
  cells: PlannedCell<T>[];
  height: number;
  /** Set on the label and subtotal rows a grouped table adds. They have no cells. */
  group?: PlannedGroupRow;
  /** Outline of the row in a grouped table. */
  outline?: WorksheetRowOutline;
}

export interface PlannedMergeRange {
  startRow: number;
  endRow: number;
  startCol: number;
  endCol: number;
}

export interface PlannerStats {
  columnWidths: Map<string, number>;
  rowHeights: Map<number, number>;
  /** Columns whose text cells look like numbers: their "number stored as text" warning is off. */
  numericTextColumns: Set<string>;
}

export interface PlannerResult<T extends object> {
  columns: ResolvedColumn<T>[];
  rows: PlannedPhysicalRow<T>[];
  merges: PlannedMergeRange[];
  stats: PlannerStats;
}

interface ResolvedColumnsPlannerInput<T extends object> {
  measureHeightAtWrite?: boolean;
  preparedColumns?: Array<unknown[] | undefined>;
  kind: "report" | "excel-table";
  columns: ResolvedColumn<T>[];
  excelTableName?: string;
  context?: SchemaContext;
  textOverflow?: TextOverflowPolicy;
  /** Extra auto width, by column id, that cell padding takes. */
  paddingWidths?: Map<string, number>;
  /** Formula cells store their computed value. Default: Excel tables only. */
  storeFormulaValues?: boolean;
  /** Label and subtotal rows to insert around the records of a grouped table. */
  rowGroups?: RowGroupLayout;
  /** The tables the formulas read (`.uses()`), bound by the workbook. */
  tables?: FormulaTableResolver;
}

interface SummaryBinding<T extends object> {
  columnId: string;
  summaryIndex: number;
  definition: SummaryDefinition<T>;
  runtime: SummaryRuntime;
}

export type { SummaryBinding };

function defaultColumnHeader(id: string) {
  return (
    id.charAt(0).toUpperCase() +
    id
      .split(/(?=[A-Z])/)
      .join(" ")
      .toLowerCase()
      .slice(1)
      .replaceAll("_", " ")
  );
}

function toCellDataValues(value: unknown, wallClock: WallClock | undefined): CellData[] {
  const values = Array.isArray(value) ? (value as unknown[]) : [value];
  if (!wallClock && !values.some((item) => typeof item === "bigint")) return values as CellData[];
  // A bigint is written as the number or text it becomes, so it is padded, measured and stored
  // (inline or shared string) as that. Dates shift once, where they become cells: widths, pivots,
  // charts, totals and stored formula values read these.
  return values.map((item) =>
    typeof item === "bigint"
      ? bigintCellValue(item)
      : toWallClockValue(item as CellData, wallClock),
  );
}

function invokeRowStyle<T extends object>(params: {
  style: Extract<NonNullable<ResolvedColumn<T>["style"]>, (...args: any[]) => unknown>;
  row: T;
  rowIndex: number;
  subRowIndex: number;
  ctx?: SchemaContext;
}) {
  if (params.style.length >= 3) {
    return (
      params.style as (row: T, rowIndex: number, subRowIndex: number) => CellStyle | undefined
    )(params.row, params.rowIndex, params.subRowIndex);
  }

  return (params.style as (context: unknown) => CellStyle | undefined)({
    ...params.row,
    ctx: params.ctx,
    row: params.row,
    rowIndex: params.rowIndex,
    subRowIndex: params.subRowIndex,
  });
}

function invokeRowFormat<T extends object>(params: {
  format: Extract<NonNullable<ResolvedColumn<T>["format"]>, (...args: any[]) => unknown>;
  row: T;
  rowIndex: number;
  subRowIndex: number;
  ctx?: SchemaContext;
}) {
  if (params.format.length >= 3) {
    return (params.format as (row: T, rowIndex: number, subRowIndex: number) => string | undefined)(
      params.row,
      params.rowIndex,
      params.subRowIndex,
    );
  }

  return (params.format as (context: unknown) => string | undefined)({
    ...params.row,
    ctx: params.ctx,
    row: params.row,
    rowIndex: params.rowIndex,
    subRowIndex: params.subRowIndex,
  });
}

// The merged style of a column whose style and number format do not depend on the row.
const staticColumnStyles = new WeakMap<object, CellStyle | undefined>();

// Row styles a schema's rows() returns, merged under one column's style, by row style content.
// Bounded like the body style cache: a row style that varies per row stops growing it.
const MAX_ROW_STYLE_KEYS_PER_COLUMN = 256;
const rowMergedColumnStyles = new WeakMap<object, Map<string, CellStyle | undefined>>();

interface RowStyleEntry {
  key: string;
  style: CellStyle;
}

// The row style of the last row seen, by rows() style: every column of a row asks for it, and
// the callback runs once per row.
const lastRowStyles = new WeakMap<
  object,
  {
    row: unknown;
    rowIndex: number;
    subRowIndex: number;
    ctx: SchemaContext | undefined;
    entry: RowStyleEntry | undefined;
  }
>();

function resolveRowStyleEntry<T extends object>(params: {
  rowStyle: NonNullable<ResolvedColumn<T>["rowStyle"]>;
  row: T;
  rowIndex: number;
  subRowIndex: number;
  ctx?: SchemaContext;
}): RowStyleEntry | undefined {
  const last = lastRowStyles.get(params.rowStyle);
  if (
    last &&
    last.row === params.row &&
    last.rowIndex === params.rowIndex &&
    last.subRowIndex === params.subRowIndex &&
    last.ctx === params.ctx
  ) {
    return last.entry;
  }

  const style =
    typeof params.rowStyle === "function"
      ? invokeRowStyle({
          ctx: params.ctx,
          row: params.row,
          rowIndex: params.rowIndex,
          style: params.rowStyle,
          subRowIndex: params.subRowIndex,
        })
      : params.rowStyle;
  const entry = style ? { key: JSON.stringify(style), style } : undefined;
  lastRowStyles.set(params.rowStyle, {
    row: params.row,
    rowIndex: params.rowIndex,
    subRowIndex: params.subRowIndex,
    ctx: params.ctx,
    entry,
  });
  return entry;
}

export function resolveColumnCellStyle<T extends object>(params: {
  column: ResolvedColumn<T>;
  row: T;
  rowIndex: number;
  subRowIndex: number;
  ctx?: SchemaContext;
}): CellStyle | undefined {
  const columnStyle = resolveOwnColumnCellStyle(params);
  if (!params.column.rowStyle) return columnStyle;

  const rowStyle = resolveRowStyleEntry({ ...params, rowStyle: params.column.rowStyle });
  if (!rowStyle) return columnStyle;

  // The column's style wins over the row's, property by property.
  const isStatic =
    typeof params.column.style !== "function" && typeof params.column.format !== "function";
  if (!isStatic) return deepMerge<CellStyle>(rowStyle.style, columnStyle);

  // A fixed column style merges to one style per distinct row style: zebra stripes add two.
  let byRowStyle = rowMergedColumnStyles.get(params.column);
  if (!byRowStyle) {
    byRowStyle = new Map();
    rowMergedColumnStyles.set(params.column, byRowStyle);
  }
  const cached = byRowStyle.get(rowStyle.key);
  if (cached) return cached;
  const merged = reuseCellStyle(deepMerge<CellStyle>(rowStyle.style, columnStyle));
  if (byRowStyle.size < MAX_ROW_STYLE_KEYS_PER_COLUMN) byRowStyle.set(rowStyle.key, merged);
  return merged;
}

function resolveOwnColumnCellStyle<T extends object>(params: {
  column: ResolvedColumn<T>;
  row: T;
  rowIndex: number;
  subRowIndex: number;
  ctx?: SchemaContext;
}): CellStyle | undefined {
  const isStatic =
    typeof params.column.style !== "function" && typeof params.column.format !== "function";
  if (isStatic && staticColumnStyles.has(params.column)) {
    return staticColumnStyles.get(params.column);
  }

  const baseStyle =
    typeof params.column.style === "function"
      ? invokeRowStyle({
          ctx: params.ctx,
          row: params.row,
          rowIndex: params.rowIndex,
          style: params.column.style,
          subRowIndex: params.subRowIndex,
        })
      : params.column.style;
  const numberFormat =
    typeof params.column.format === "function"
      ? invokeRowFormat({
          ctx: params.ctx,
          format: params.column.format,
          row: params.row,
          rowIndex: params.rowIndex,
          subRowIndex: params.subRowIndex,
        })
      : params.column.format;

  // Without a number format the style is used as returned; writers only read it.
  const style =
    !baseStyle && !numberFormat
      ? undefined
      : numberFormat
        ? { ...(baseStyle ?? {}), numFmt: numberFormat }
        : baseStyle;

  if (isStatic) {
    const reused = style && reuseCellStyle({ ...style });
    staticColumnStyles.set(params.column, reused);
    return reused;
  }

  return style;
}

function invokeRowImageValue<T extends object>(params: {
  value: (context: unknown) => unknown;
  row: T;
  rowIndex: number;
  subRowIndex: number;
  ctx?: SchemaContext;
}) {
  return (params.value as (context: unknown) => unknown)({
    ...params.row,
    ctx: params.ctx,
    row: params.row,
    rowIndex: params.rowIndex,
    subRowIndex: params.subRowIndex,
  });
}

function resolveImageOptionValue<T extends object, TValue>(params: {
  value: TValue | ((context: any) => TValue | undefined) | undefined;
  row: T;
  rowIndex: number;
  subRowIndex: number;
  ctx?: SchemaContext;
}) {
  if (typeof params.value !== "function") {
    return params.value;
  }

  return invokeRowImageValue({
    ctx: params.ctx,
    row: params.row,
    rowIndex: params.rowIndex,
    subRowIndex: params.subRowIndex,
    value: params.value as (context: unknown) => unknown,
  }) as TValue | undefined;
}

function resolveImageAlt<T extends object>(params: {
  column: ResolvedColumn<T>;
  row: T;
  rowIndex: number;
  subRowIndex: number;
  ctx?: SchemaContext;
}) {
  const alt = params.column.image?.alt;
  if (!alt) {
    return undefined;
  }

  if (typeof alt === "function") {
    return resolveImageOptionValue({
      ctx: params.ctx,
      row: params.row,
      rowIndex: params.rowIndex,
      subRowIndex: params.subRowIndex,
      value: alt,
    });
  }

  const pathValue = getValueAtPath(params.row, alt);
  return typeof pathValue === "string" ? pathValue : alt;
}

function resolveImageSourceValue<T extends object>(params: {
  column: ResolvedColumn<T>;
  row: T;
  sourceValue?: unknown;
  ctx?: SchemaContext;
}) {
  if (params.sourceValue !== undefined) {
    return params.sourceValue;
  }

  if (!params.column.accessor) {
    return undefined;
  }

  return resolveAccessor(params.row, params.column.accessor as any, params.ctx);
}

export function resolveColumnImage<T extends object>(params: {
  column: ResolvedColumn<T>;
  row: T;
  rowIndex: number;
  subRowIndex: number;
  sourceValue?: unknown;
  ctx?: SchemaContext;
}): PlannedImage | undefined {
  if (!params.column.image || params.column.image.source === "url") {
    return undefined;
  }

  const sourceValue = resolveImageSourceValue(params);
  const options: ImageColumnOptions = {
    mediaType: resolveImageOptionValue({
      ctx: params.ctx,
      row: params.row,
      rowIndex: params.rowIndex,
      subRowIndex: params.subRowIndex,
      value: params.column.image.mediaType,
    }),
    alt: resolveImageAlt(params),
    size: params.column.image.size,
    fit: params.column.image.fit,
    padding: params.column.image.padding,
  };

  return resolveImageValue(sourceValue as ImageSourceValue, options);
}

export function resolveColumnImageUrl<T extends object>(params: {
  column: ResolvedColumn<T>;
  row: T;
  rowIndex: number;
  subRowIndex: number;
  sourceValue?: unknown;
  ctx?: SchemaContext;
}): PlannedImageUrl | undefined {
  if (!params.column.image || params.column.image.source !== "url") {
    return undefined;
  }

  const sourceValue = resolveImageSourceValue(params);

  return resolveImageUrlValue(sourceValue as ImageUrlSourceValue, {
    alt: resolveImageAlt(params),
    size: params.column.image.size,
    fit: params.column.image.fit,
  });
}

export function resolveColumnCellValues<T extends object>(params: {
  column: ResolvedColumn<T>;
  imageUrl?: PlannedImageUrl;
  transformed: unknown;
}): CellData[] {
  if (params.column.formula) {
    return [];
  }

  if (params.imageUrl) {
    return [formulaCell(writeImageFormula(params.imageUrl))];
  }

  if (params.column.image) {
    return [null];
  }

  const values = toCellDataValues(params.transformed, params.column.wallClock);
  if (params.column.dataBar || params.column.colorScale || params.column.iconSet) {
    for (const value of values) assertNumericVisualValue(params.column, value);
  }
  return values;
}

/**
 * `dataBar` and `colorScale` shade a cell by its number. The types reject other values from an
 * accessor or formula; a `transform` is checked here, as its cells are planned.
 */
export function assertNumericVisualValue<T extends object>(
  column: ResolvedColumn<T>,
  value: CellData,
) {
  if (value === null || value === undefined || typeof value === "number") return;
  const option = column.dataBar ? "dataBar" : column.colorScale ? "colorScale" : "iconSet";
  const kind =
    typeof value === "string"
      ? `the text ${JSON.stringify(value.length > 40 ? `${value.slice(0, 40)}…` : value)}`
      : value instanceof Date
        ? "a date"
        : typeof value === "boolean"
          ? "a boolean"
          : "a value that is not a number";
  throw new Error(
    `Column '${column.id}' has a ${option}, which needs numbers, and got ${kind}. Return a number or null from the accessor or transform, or remove the ${option}.`,
  );
}

function isColumnNode<T extends object>(
  node: SchemaNode<T, any>,
): node is ColumnDefinition<T, any, any, any, any, any, any> {
  return (node.kind ?? "column") === "column";
}

function isGroupNode<T extends object>(
  node: SchemaNode<T, any>,
): node is GroupDefinition<T, string, any> {
  return node.kind === "group";
}

function isDynamicNode<T extends object>(
  node: SchemaNode<T, any>,
): node is DynamicDefinition<T, string, any> {
  return node.kind === "dynamic";
}

export function resolveColumns<T extends object>(
  schema: SchemaDefinition<T, any, any, any, any, any, any, any>,
  context?: SchemaContext,
  selection?: { include?: readonly string[]; exclude?: readonly string[] },
): ResolvedColumn<T>[] {
  const columns: ResolvedColumn<T>[] = [];
  const include = selection?.include ? new Set<string>(selection.include) : null;
  const exclude = selection?.exclude ? new Set<string>(selection.exclude) : null;

  function subtreeMatchesInclude(nodes: SchemaNode<T, any>[]): boolean {
    if (!include) {
      return true;
    }

    for (const node of nodes) {
      if (include.has(node.id)) {
        return true;
      }

      if (isGroupNode(node) && subtreeMatchesInclude(node.children)) {
        return true;
      }
    }

    return false;
  }

  let declared = 0;

  function visitNodes(
    nodes: SchemaNode<T, any>[],
    groupPath: Array<{ id: string; headerLabel: string }>,
    dynamicPath: string[],
    ancestorIncluded: boolean,
    ancestorHidden = false,
    out: ResolvedColumn<T>[] = columns,
  ) {
    // Nodes are visited in declaration order, so formulas are computed after what they read, and
    // their columns are laid out in display order once the level is done.
    const displayOrder = placedNodeOrder(nodes);
    const segments = displayOrder ? new Map<SchemaNode<T, any>, ResolvedColumn<T>[]>() : undefined;
    for (const node of nodes) {
      const target = segments ? [] : out;
      segments?.set(node, target);
      if (exclude?.has(node.id)) {
        continue;
      }

      // Check include before `condition` so conditions only run for nodes that can be kept.
      const included = !include || ancestorIncluded || include.has(node.id);
      const keptForDescendants =
        isGroupNode(node) && !included && subtreeMatchesInclude(node.children);
      if (!included && !keptForDescendants) {
        continue;
      }

      if (node.condition && !node.condition({ ctx: context as never })) {
        continue;
      }

      if (isColumnNode(node)) {
        const textContext = { ctx: context as never };
        const validation = normalizeValidationInput(node.validation);
        const totalsRow =
          node.totalsRow && "label" in node.totalsRow
            ? { label: resolveLazyText(node.totalsRow.label, textContext) ?? "" }
            : node.totalsRow;

        target.push({
          ...node,
          declarationIndex: declared++,
          dynamicPath: [...dynamicPath],
          groupId: groupPath[groupPath.length - 1]?.id,
          groupPath: [...groupPath],
          headerLabel: resolveLazyText(node.header, textContext) ?? defaultColumnHeader(node.id),
          scopeIds: [...groupPath.map((group) => group.id), ...dynamicPath],
          ...(totalsRow ? { totalsRow } : {}),
          ...(validation ? { validation: resolveValidationRule(validation, textContext) } : {}),
          ...(ancestorHidden ? { hidden: true } : {}),
          ...(schema.rows?.style ? { rowStyle: schema.rows.style } : {}),
        } as ResolvedColumn<T>);
        continue;
      }

      if (isGroupNode(node)) {
        visitNodes(
          node.children,
          [
            ...groupPath,
            {
              id: node.id,
              headerLabel:
                resolveLazyText(node.header, { ctx: context as never }) ??
                defaultColumnHeader(node.id),
            },
          ],
          dynamicPath,
          ancestorIncluded || (include?.has(node.id) ?? false),
          ancestorHidden || node.hidden === true,
          target,
        );
        continue;
      }

      if (isDynamicNode(node)) {
        const dynamicBuilder =
          schema.kind === "excel-table"
            ? ExcelTableSchemaBuilder.create<T, any>()
            : SchemaBuilder.create<T, any>();
        node.build(dynamicBuilder as never, { ctx: context as never });
        const built = dynamicBuilder.build();
        if (built.rows) {
          throw new Error(
            `rows() was called inside dynamic block '${node.id}'. Row styles cover the whole table: call rows() on the schema, after its columns.`,
          );
        }
        visitNodes(
          built.columns as SchemaNode<T, any>[],
          groupPath,
          [...dynamicPath, node.id],
          ancestorIncluded || (include?.has(node.id) ?? false),
          ancestorHidden,
          target,
        );
      }
    }

    if (displayOrder) {
      for (const node of displayOrder) out.push(...segments!.get(node)!);
    }
  }

  visitNodes(schema.columns as SchemaNode<T, any>[], [], [], false);
  return columns;
}

const placedNodeOrders = new WeakMap<object, SchemaNode<any, any>[] | null>();

/**
 * A level's nodes in display order, when a column there has `place`; else null. Columns placed
 * against the same target keep their declaration order.
 */
function placedNodeOrder<T extends object>(
  nodes: SchemaNode<T, any>[],
): SchemaNode<T, any>[] | null {
  let order = placedNodeOrders.get(nodes);
  if (order !== undefined) return order as SchemaNode<T, any>[] | null;
  order = null;
  if (nodes.some((node) => isColumnNode(node) && node.place)) {
    order = [];
    const lastPlacedAfter = new Map<string, SchemaNode<T, any>>();
    for (const node of nodes) {
      const place = isColumnNode(node) ? node.place : undefined;
      const targetId = place?.before ?? place?.after;
      const anchor =
        place?.after !== undefined
          ? (lastPlacedAfter.get(place.after) ?? order.find((item) => item.id === targetId))
          : order.find((item) => item.id === targetId);
      if (!place || !anchor) {
        order.push(node);
        continue;
      }
      const index = order.indexOf(anchor);
      if (place.before !== undefined) {
        order.splice(index, 0, node);
      } else {
        order.splice(index + 1, 0, node);
        lastPlacedAfter.set(place.after!, node);
      }
    }
  }
  placedNodeOrders.set(nodes, order);
  return order;
}

/**
 * Column indexes in the order their values are computed: declaration order, which differs from
 * display order once a column is placed. Null when they are the same.
 */
const evaluationOrders = new WeakMap<object, number[] | null>();

export function columnEvaluationOrder(columns: readonly ResolvedColumn<any>[]): number[] | null {
  let order = evaluationOrders.get(columns);
  if (order !== undefined) return order;
  order = null;
  for (let index = 1; index < columns.length; index += 1) {
    if ((columns[index]!.declarationIndex ?? 0) < (columns[index - 1]!.declarationIndex ?? 0)) {
      order = columns
        .map((_, columnIndex) => columnIndex)
        .sort((a, b) => (columns[a]!.declarationIndex ?? 0) - (columns[b]!.declarationIndex ?? 0));
      break;
    }
  }
  evaluationOrders.set(columns, order);
  return order;
}

/** `columns.map(fn)`, calling `fn` in evaluation order. */
export function mapColumnsInEvaluationOrder<T extends object, TResult>(
  columns: ResolvedColumn<T>[],
  fn: (column: ResolvedColumn<T>, columnIndex: number) => TResult,
): TResult[] {
  const order = columnEvaluationOrder(columns);
  if (!order) return columns.map(fn);
  const results = new Array<TResult>(columns.length);
  for (const columnIndex of order) results[columnIndex] = fn(columns[columnIndex]!, columnIndex);
  return results;
}

export function createPlannerStats(
  columns: ResolvedColumn<any>[],
  paddingWidths?: Map<string, number>,
): PlannerStats {
  const columnWidths = new Map<string, number>();

  for (const column of columns) {
    const headerWidth = measurePrimitiveValue(column.headerLabel);
    // The buffered writer never measures formula results, so a padded formula column starts wide
    // enough for the indent. Both writers start here, so they add the same width.
    const formulaPaddingWidth = column.formula ? (paddingWidths?.get(column.id) ?? 0) : 0;
    columnWidths.set(column.id, column.width ?? headerWidth + formulaPaddingWidth);
  }

  return {
    columnWidths,
    rowHeights: new Map(),
    numericTextColumns: new Set(),
  };
}

export function createSummaryBindings<T extends object>(
  columns: ResolvedColumn<T>[],
): Array<SummaryBinding<T>> {
  const bindings: Array<SummaryBinding<T>> = [];

  for (const column of columns) {
    if (!column.summary) continue;
    const summaries = normalizeSummaryInput(column.summary) ?? [];

    for (const [summaryIndex, definition] of summaries.entries()) {
      bindings.push({
        columnId: column.id,
        summaryIndex,
        definition,
        runtime: createSummaryRuntime(definition),
      });
    }
  }

  return bindings;
}

export function planRows<T extends object>(
  schema: SchemaDefinition<T, any, any, any, any, any, any, any>,
  rows: readonly T[],
): PlannerResult<T>;
export function planRows<T extends object>(
  schema: ResolvedColumnsPlannerInput<T>,
  rows: readonly T[],
): PlannerResult<T>;
export function planRows<T extends object>(
  schema: SchemaDefinition<T, any, any, any, any, any, any, any> | ResolvedColumnsPlannerInput<T>,
  rows: readonly T[],
): PlannerResult<T> {
  const columns = isResolvedColumnsInput(schema) ? schema.columns : resolveColumns(schema);
  const measureHeightAtWrite = isResolvedColumnsInput(schema) && schema.measureHeightAtWrite;
  const preparedColumns = isResolvedColumnsInput(schema) ? schema.preparedColumns : undefined;
  const excelTableName = isResolvedColumnsInput(schema) ? schema.excelTableName : undefined;
  const context = isResolvedColumnsInput(schema) ? schema.context : undefined;
  const textOverflow = isResolvedColumnsInput(schema) ? schema.textOverflow : undefined;
  const paddingWidths = isResolvedColumnsInput(schema) ? schema.paddingWidths : undefined;
  const tables = isResolvedColumnsInput(schema) ? schema.tables : undefined;
  const storeFormulaValues =
    (isResolvedColumnsInput(schema) ? schema.storeFormulaValues : undefined) ??
    schema.kind === "excel-table";
  const stats = createPlannerStats(columns, paddingWidths);
  const plannedRows: PlannedPhysicalRow<T>[] = [];
  const merges: PlannedMergeRange[] = [];
  const singleRowFormulaByColumnId = new Map<string, ((rowIndex: number) => string) | undefined>();
  const getSingleRowFormula = (column: ResolvedColumn<T>) => {
    if (!singleRowFormulaByColumnId.has(column.id)) {
      const expr = getTableFormulaExpr(columns, column, column.formula!, context);
      singleRowFormulaByColumnId.set(
        column.id,
        compileSingleRowFormula({
          column,
          columns,
          expr,
          formulaMode: schema.kind,
          tableName: excelTableName,
          tables,
        }),
      );
    }
    return singleRowFormulaByColumnId.get(column.id);
  };
  const hasFormulas = columns.some((column) => column.formula !== undefined);
  const hasImages = columns.some((column) => column.image !== undefined);
  const hasHyperlinks = columns.some((column) => column.hyperlink !== undefined);
  const hasNotes = columns.some((column) => column.note !== undefined);
  const columnNumFmts = columns.map((column) => staticColumnNumFmt(column));
  const columnPaddingWidths = columns.map((column) => paddingWidths?.get(column.id) ?? 0);
  let allSingleRow: boolean | undefined;
  // A stored formula value is measured like any value once it is known, as the streaming builder
  // does. Formulas that store none keep the width of their header.
  const measureFormulaValues = (column: ResolvedColumn<T>, values: CellData[]) => {
    if (!storeFormulaValues) return;
    const paddingWidth = paddingWidths?.get(column.id) ?? 0;
    const measuredWidth = Math.max(
      ...values.map((value) =>
        withPaddingWidth(
          measurePrimitiveValue(getCellPrimitiveValue(value), staticColumnNumFmt(column)),
          value,
          paddingWidth,
        ),
      ),
      0,
    );
    stats.columnWidths.set(
      column.id,
      resolveColumnWidth({
        column,
        currentWidth: stats.columnWidths.get(column.id) ?? 0,
        measuredWidth,
      }),
    );
  };

  let physicalRowIndex = 0;
  const rowGroups = isResolvedColumnsInput(schema) ? schema.rowGroups : undefined;
  // Label rows open a group: its rows start below. `end` closes it before its subtotal rows.
  const insertGroupRows = (markers: RowGroupMarker[] | undefined) => {
    if (!markers) return;
    for (const marker of markers) {
      if (marker.kind === "end") {
        marker.group.contentEnd = physicalRowIndex - 1;
        continue;
      }
      if (marker.kind === "header") marker.group.contentStart = physicalRowIndex + 1;
      const group: PlannedGroupRow = {
        kind: marker.kind,
        group: marker.group,
        ...(marker.summaryIndex === undefined ? {} : { summaryIndex: marker.summaryIndex }),
      };
      const height = getDefaultRowHeight();
      const outline = rowGroupRowOutline(rowGroups!.collapsed, group);
      plannedRows.push({
        logicalRowIndex: -1,
        physicalRowIndex,
        logicalRowStartIndex: physicalRowIndex,
        logicalRowHeight: 1,
        cells: [],
        height,
        group,
        ...(outline ? { outline } : {}),
      });
      stats.rowHeights.set(physicalRowIndex, height);
      physicalRowIndex += 1;
    }
  };

  rows.forEach((row, logicalRowIndex) => {
    if (rowGroups) insertGroupRows(rowGroups.markersBefore[logicalRowIndex]);
    let rowHeight = 1;
    const rawCells = columns.map((column, columnIndex) => {
      const prepared = preparedColumns?.[columnIndex];
      const alreadyRead = prepared && logicalRowIndex < prepared.length;
      const rawValue =
        alreadyRead || column.formula
          ? undefined
          : column.accessor
            ? resolveAccessor(row, column.accessor as any, context)
            : undefined;
      const transformed = alreadyRead
        ? prepared[logicalRowIndex]
        : column.transform
          ? invokeRowTransform({
              ctx: context,
              row,
              rowIndex: logicalRowIndex,
              transform: column.transform,
              value: rawValue,
            })
          : ((rawValue ?? column.defaultValue ?? null) as
              | PrimitiveCellValue
              | PrimitiveCellValue[]);
      const image =
        hasImages && column.image
          ? resolveColumnImage({
              column,
              row,
              rowIndex: logicalRowIndex,
              subRowIndex: 0,
              sourceValue: rawValue,
              ctx: context,
            })
          : undefined;
      const imageUrl =
        hasImages && column.image
          ? resolveColumnImageUrl({
              column,
              row,
              rowIndex: logicalRowIndex,
              subRowIndex: 0,
              sourceValue: rawValue,
              ctx: context,
            })
          : undefined;
      const values = clipCellDataText(
        resolveColumnCellValues({
          column,
          imageUrl,
          transformed,
        }),
        textOverflow,
      );
      rowHeight = Math.max(rowHeight, values.length);
      if (!column.errorIndicator && !stats.numericTextColumns.has(column.id)) {
        if (values.some(isNumericText)) stats.numericTextColumns.add(column.id);
      }

      if (typeof column.width !== "number") {
        const currentWidth = stats.columnWidths.get(column.id) ?? 0;
        if (
          !(
            typeof column.maxWidth === "number" &&
            currentWidth === column.maxWidth &&
            (typeof column.minWidth !== "number" || column.maxWidth >= column.minWidth)
          )
        ) {
          const paddingWidth = columnPaddingWidths[columnIndex]!;
          const numFmt = columnNumFmts[columnIndex];
          let measuredWidth = 0;
          for (let vi = 0; vi < values.length; vi += 1) {
            const w = withPaddingWidth(
              measurePrimitiveValue(getCellPrimitiveValue(values[vi]!), numFmt),
              values[vi]!,
              paddingWidth,
            );
            if (w > measuredWidth) measuredWidth = w;
          }
          if (image) measuredWidth = Math.max(measuredWidth, imageWidthToColumnWidth(image));
          if (imageUrl)
            measuredWidth = Math.max(measuredWidth, imageUrlWidthToColumnWidth(imageUrl));
          stats.columnWidths.set(
            column.id,
            resolveColumnWidth({
              column,
              currentWidth,
              measuredWidth,
            }),
          );
        }
      }

      return {
        column,
        image,
        imageUrl,
        values,
      };
    });

    const rowStartIndex = physicalRowIndex;
    // Records that fill one row use compiled formulas. The series maps then only serve stored
    // formula values, evaluated from the row's values, and formulas that did not compile, which
    // are serialized row by row.
    const singleRow = rowHeight === 1;
    const tracksSeries =
      hasFormulas &&
      (!singleRow ||
        storeFormulaValues ||
        !(allSingleRow ??= columns.every(
          (column) => !column.formula || getSingleRowFormula(column) !== undefined,
        )));
    const seriesModeByColumnId = tracksSeries ? new Map<string, RowSeriesMode>() : undefined;
    const valuesByColumnId = tracksSeries ? new Map<string, CellData[]>() : undefined;
    const expandedCells = !hasFormulas
      ? columns.map((column, columnIndex) => {
          const values = rawCells[columnIndex]!.values;
          const seriesMode: RowSeriesMode =
            values.length > 1 || column.sparkline ? "expanded" : "scalar";
          return {
            columnId: column.id,
            column,
            images: rawCells[columnIndex]!.image ? [rawCells[columnIndex]!.image] : [],
            imageUrls: rawCells[columnIndex]!.imageUrl ? [rawCells[columnIndex]!.imageUrl] : [],
            values,
            seriesMode,
          };
        })
      : mapColumnsInEvaluationOrder(columns, (column, columnIndex) => {
          if (!column.formula) {
            const values = rawCells[columnIndex]!.values;
            const seriesMode = values.length > 1 || column.sparkline ? "expanded" : "scalar";
            if (tracksSeries) {
              seriesModeByColumnId!.set(column.id, seriesMode);
              valuesByColumnId!.set(column.id, values);
            }

            return {
              columnId: column.id,
              column,
              images: rawCells[columnIndex]!.image ? [rawCells[columnIndex]!.image] : [],
              imageUrls: rawCells[columnIndex]!.imageUrl ? [rawCells[columnIndex]!.imageUrl] : [],
              values,
              seriesMode,
            };
          }

          // The callback only sees DSL helpers and the table context, so one expression serves every row.
          const expr = getTableFormulaExpr(columns, column, column.formula, context);
          const singleRowFormula = singleRow ? getSingleRowFormula(column) : undefined;
          if (singleRowFormula) {
            const values = clipCellDataText(
              [
                formulaCell(
                  singleRowFormula(rowStartIndex),
                  storeFormulaValues
                    ? evaluateFormulaExpr(
                        expr,
                        createFormulaEvaluationContext({
                          columns,
                          valuesByColumnId: valuesByColumnId!,
                          seriesModeByColumnId: seriesModeByColumnId!,
                          subRowIndex: 0,
                          tables,
                        }),
                      )
                    : undefined,
                ),
              ],
              textOverflow,
            );
            measureFormulaValues(column, values);
            if (tracksSeries) {
              seriesModeByColumnId!.set(column.id, "scalar");
              valuesByColumnId!.set(column.id, values);
            }

            return {
              columnId: column.id,
              column,
              images: [],
              imageUrls: [],
              values,
              seriesMode: "scalar" as RowSeriesMode,
            };
          }
          const inferredSeriesMode: RowSeriesMode = formulaUsesSeriesAggregate(expr)
            ? "scalar"
            : rowHeight > 1 && formulaUsesExpandedRefs(expr, seriesModeByColumnId!, columns)
              ? "expanded"
              : "scalar";
          const seriesMode: RowSeriesMode =
            column.expansion === "expand"
              ? "expanded"
              : column.expansion === "single"
                ? "scalar"
                : inferredSeriesMode;
          seriesModeByColumnId!.set(column.id, seriesMode);
          const rowSeriesBoundsByColumnId = createRowSeriesBoundsByColumnId(
            seriesModeByColumnId!,
            rowStartIndex,
            rowHeight,
          );

          const values = clipCellDataText(
            seriesMode === "expanded"
              ? Array.from({ length: rowHeight }, (_, subRowIndex) =>
                  resolveFormulaCell({
                    column,
                    columns,
                    expr,
                    formulaMode: schema.kind,
                    tableName: excelTableName,
                    tables,
                    ctx: context,
                    rowIndex: rowStartIndex + subRowIndex,
                    referenceRowsByColumnId: createReferenceRowsByColumnId(
                      seriesModeByColumnId!,
                      rowStartIndex,
                      subRowIndex,
                    ),
                    rowSeriesBoundsByColumnId,
                    value: storeFormulaValues
                      ? evaluateFormulaExpr(
                          expr,
                          createFormulaEvaluationContext({
                            columns,
                            valuesByColumnId: valuesByColumnId!,
                            seriesModeByColumnId: seriesModeByColumnId!,
                            subRowIndex,
                            tables,
                          }),
                        )
                      : undefined,
                  }),
                )
              : [
                  resolveFormulaCell({
                    column,
                    columns,
                    expr,
                    formulaMode: schema.kind,
                    tableName: excelTableName,
                    tables,
                    ctx: context,
                    rowIndex: rowStartIndex,
                    referenceRowsByColumnId: createReferenceRowsByColumnId(
                      seriesModeByColumnId!,
                      rowStartIndex,
                      0,
                    ),
                    rowSeriesBoundsByColumnId,
                    value: storeFormulaValues
                      ? evaluateFormulaExpr(
                          expr,
                          createFormulaEvaluationContext({
                            columns,
                            valuesByColumnId: valuesByColumnId!,
                            seriesModeByColumnId: seriesModeByColumnId!,
                            subRowIndex: 0,
                            tables,
                          }),
                        )
                      : undefined,
                  }),
                ],
            textOverflow,
          );
          measureFormulaValues(column, values);
          valuesByColumnId!.set(column.id, values);

          return {
            columnId: column.id,
            column,
            images: [],
            imageUrls: [],
            values,
            seriesMode,
          };
        });

    for (let subRowIndex = 0; subRowIndex < rowHeight; subRowIndex++) {
      const textHeight = measureHeightAtWrite
        ? getDefaultRowHeight()
        : estimateRowHeight(
            expandedCells.map((cell) => getCellPrimitiveValue(cell.values[subRowIndex] ?? null)),
            expandedCells.map((cell) =>
              resolveColumnCellStyle({
                column: cell.column,
                ctx: context,
                row,
                rowIndex: logicalRowIndex,
                subRowIndex,
              }),
            ),
          );
      const imageHeight = hasImages
        ? Math.max(
            ...expandedCells.map((cell) =>
              cell.images[subRowIndex] ? imageHeightToPoints(cell.images[subRowIndex]!) : 0,
            ),
            ...expandedCells.map((cell) =>
              cell.imageUrls[subRowIndex]
                ? imageUrlHeightToPoints(cell.imageUrls[subRowIndex]!)
                : 0,
            ),
            0,
          )
        : 0;
      const physicalHeight = Math.max(textHeight, imageHeight);

      plannedRows.push({
        logicalRowIndex,
        physicalRowIndex,
        logicalRowStartIndex: rowStartIndex,
        logicalRowHeight: rowHeight,
        height: physicalHeight,
        ...(rowGroups ? { outline: rowGroupRecordOutline(rowGroups, subRowIndex, rowHeight) } : {}),
        cells: expandedCells.map((cell) => ({
          columnId: cell.columnId,
          value: cell.values[subRowIndex] ?? null,
          hyperlink: hasHyperlinks
            ? resolveCellHyperlink({
                column: cell.column,
                row,
                rowIndex: logicalRowIndex,
                subRowIndex,
                ctx: context,
              })
            : undefined,
          image: hasImages ? cell.images[subRowIndex] : undefined,
          // A single value is merged across the record's rows: its note goes on the first one.
          ...(!hasNotes ||
          cell.column.note === undefined ||
          (subRowIndex > 0 && cell.values.length <= 1)
            ? {}
            : {
                note: resolveCellNote({
                  column: cell.column,
                  row,
                  rowIndex: logicalRowIndex,
                  subRowIndex,
                  value: cell.values[subRowIndex] ?? null,
                  ctx: context,
                }),
              }),
          sourceRow: row,
          sourceRowIndex: logicalRowIndex,
          subRowIndex,
        })),
      });

      if (!measureHeightAtWrite) stats.rowHeights.set(physicalRowIndex, physicalHeight);
      physicalRowIndex += 1;
    }

    if (rowHeight > 1) {
      expandedCells.forEach((cell, columnIndex) => {
        if (cell.seriesMode === "scalar") {
          merges.push({
            startRow: physicalRowIndex - rowHeight,
            endRow: physicalRowIndex - 1,
            startCol: columnIndex,
            endCol: columnIndex,
          });
        }
      });
    }
  });
  if (rowGroups) insertGroupRows(rowGroups.markersAfter);

  return {
    columns,
    rows: plannedRows,
    merges,
    stats,
  };
}

function isResolvedColumnsInput<T extends object>(
  value: SchemaDefinition<T, any, any, any, any, any, any, any> | ResolvedColumnsPlannerInput<T>,
): value is ResolvedColumnsPlannerInput<T> {
  return value.columns.length > 0 && "headerLabel" in value.columns[0]!;
}
