import {
  resolveColumnCellStyle,
  resolveColumnCellValues,
  resolveColumnImage,
  resolveColumnImageUrl,
  type PlannedImageUrl,
  type PlannedImage,
  type ResolvedColumn,
} from "../planner/rows";
import type { PrimitiveCellValue, SchemaContext } from "../schema/builder";
import type { SharedStringsCollector } from "../ooxml/shared-strings";
import type { TextOverflowPolicy } from "../workbook/internal/limits";
import { clipCellDataText } from "../workbook/internal/text-overflow";
import { serializeCell, serializeInlineStringCell } from "../ooxml/cells";
import { xmlElement } from "../ooxml/xml";
import {
  resolveSubRowOutline,
  worksheetRowOutlineAttributes,
  type SubRowGroups,
} from "../ooxml/worksheet-parts";
import { resolveAccessor, type AccessorRowScope } from "../core/accessor";
import { estimateRowHeight, measurePrimitiveValue, resolveColumnWidth } from "../planner/metrics";
import type { CellStyle, FontStyle } from "../styles/types";
import { formulaCell, getCellPrimitiveValue, type CellData } from "../cell-data";
import {
  imageHeightToPoints,
  imageUrlHeightToPoints,
  imageUrlWidthToColumnWidth,
  imageWidthToColumnWidth,
} from "../image/runtime";
import type { FormulaExpr } from "../formula/expr";
import type { ResolvedCellNote } from "../notes/types";
import { evaluateFormulaExpr } from "../formula/evaluate";
import type { PlannedHyperlink } from "../planner/rows";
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
  buildFormulaExpr,
  compileSingleRowFormula,
  type RowSeriesMode,
} from "../planner/cells";

interface ExpandedRow<T extends object> {
  row: T;
  sourceRowIndex: number;
  valuesByColumn: CellData[][];
  hyperlinksByColumn: Array<Array<PlannedHyperlink | undefined>>;
  imagesByColumn?: Array<Array<PlannedImage | undefined>>;
  imageUrlsByColumn?: Array<Array<PlannedImageUrl | undefined>>;
  notesByColumn?: Array<Array<ResolvedCellNote | undefined>>;
  height: number;
  physicalRowHeights: number[];
  stylesByRow: Array<Array<CellStyle | undefined>>;
}

type SingleRowFormula = ((rowIndex: number) => string) | undefined;

const formulaExprCache = new WeakMap<
  object,
  {
    ctx: SchemaContext | undefined;
    byColumnId: Map<string, FormulaExpr<string, string>>;
    singleRowByColumnId: Map<string, SingleRowFormula>;
    /** Whether every formula column compiled, so one-row records need no series maps. */
    allSingleRow?: boolean;
  }
>();

function getTableFormulaEntry<T extends object>(
  columns: ResolvedColumn<T>[],
  ctx: SchemaContext | undefined,
) {
  let entry = formulaExprCache.get(columns);
  if (!entry || entry.ctx !== ctx) {
    entry = { ctx, byColumnId: new Map(), singleRowByColumnId: new Map() };
    formulaExprCache.set(columns, entry);
  }
  return entry;
}

// One stream table keeps one `columns` array and one context for all its rows. The formula callback
// only sees DSL helpers and that context, so its expression is built once per table, not per row.
function getTableFormulaExpr<T extends object>(
  columns: ResolvedColumn<T>[],
  column: ResolvedColumn<T>,
  formula: NonNullable<ResolvedColumn<T>["formula"]>,
  ctx: SchemaContext | undefined,
): FormulaExpr<string, string> {
  const entry = getTableFormulaEntry(columns, ctx);

  let expr = entry.byColumnId.get(column.id);
  if (!expr) {
    expr = buildFormulaExpr(formula, ctx);
    entry.byColumnId.set(column.id, expr);
  }

  return expr;
}

// The formula mode and table name are fixed for a table, like its columns.
function getTableSingleRowFormula<T extends object>(
  columns: ResolvedColumn<T>[],
  column: ResolvedColumn<T>,
  expr: FormulaExpr<string, string>,
  ctx: SchemaContext | undefined,
  formulaMode: "report" | "excel-table",
  tableName: string | undefined,
): SingleRowFormula {
  const entry = getTableFormulaEntry(columns, ctx);
  if (!entry.singleRowByColumnId.has(column.id)) {
    entry.singleRowByColumnId.set(
      column.id,
      compileSingleRowFormula({ column, columns, expr, formulaMode, tableName }),
    );
  }
  return entry.singleRowByColumnId.get(column.id);
}

function tableFormulasAllCompile<T extends object>(
  columns: ResolvedColumn<T>[],
  ctx: SchemaContext | undefined,
  formulaMode: "report" | "excel-table",
  tableName: string | undefined,
) {
  const entry = getTableFormulaEntry(columns, ctx);
  entry.allSingleRow ??= columns.every(
    (column) =>
      !column.formula ||
      getTableSingleRowFormula(
        columns,
        column,
        getTableFormulaExpr(columns, column, column.formula, ctx),
        ctx,
        formulaMode,
        tableName,
      ) !== undefined,
  );
  return entry.allSingleRow;
}

export function expandCommittedRow<T extends object>(
  columns: ResolvedColumn<T>[],
  row: T,
  sourceRowIndex: number,
  startingPhysicalRowIndex: number,
  formulaMode: "report" | "excel-table" = "report",
  excelTableName?: string,
  ctx?: SchemaContext,
  textOverflow?: TextOverflowPolicy,
) {
  let height = 1;
  const accessorScope: AccessorRowScope = {};
  const resolvedCellsByColumn = columns.map((column) => {
    const rawValue = column.formula
      ? undefined
      : column.accessor
        ? resolveAccessor(row, column.accessor, ctx, accessorScope)
        : undefined;
    const transformed = column.transform
      ? invokeRowTransform({
          row,
          rowIndex: sourceRowIndex,
          transform: column.transform,
          value: rawValue,
          ctx,
        })
      : ((rawValue ?? column.defaultValue ?? null) as PrimitiveCellValue | PrimitiveCellValue[]);
    const image = resolveColumnImage({
      column,
      row,
      rowIndex: sourceRowIndex,
      subRowIndex: 0,
      sourceValue: rawValue,
      ctx,
    });
    const imageUrl = resolveColumnImageUrl({
      column,
      row,
      rowIndex: sourceRowIndex,
      subRowIndex: 0,
      sourceValue: rawValue,
      ctx,
    });
    const values = clipCellDataText(
      resolveColumnCellValues({
        column,
        imageUrl,
        transformed,
      }),
      textOverflow,
    );
    height = Math.max(height, values.length);
    return { image, imageUrl, values };
  });
  // Records that fill one row use compiled formulas. The series maps then only serve Excel table
  // formulas, whose cached value is evaluated from the row's values, and formulas that did not
  // compile, which are serialized row by row.
  const singleRow = height === 1;
  const tracksSeries =
    !singleRow ||
    formulaMode === "excel-table" ||
    !tableFormulasAllCompile(columns, ctx, formulaMode, excelTableName);
  const seriesModeByColumnId = new Map<string, RowSeriesMode>();
  const valuesByColumnId = new Map<string, CellData[]>();
  const valuesByColumn = columns.map((column, columnIndex) => {
    if (!column.formula) {
      const values = resolvedCellsByColumn[columnIndex]!.values;
      if (tracksSeries) {
        seriesModeByColumnId.set(
          column.id,
          values.length > 1 || column.sparkline ? "expanded" : "scalar",
        );
        valuesByColumnId.set(column.id, values);
      }
      return values;
    }

    const expr = getTableFormulaExpr(columns, column, column.formula, ctx);
    const singleRowFormula = singleRow
      ? getTableSingleRowFormula(columns, column, expr, ctx, formulaMode, excelTableName)
      : undefined;
    if (singleRowFormula) {
      const values = clipCellDataText(
        [
          formulaCell(
            singleRowFormula(startingPhysicalRowIndex),
            formulaMode === "excel-table"
              ? evaluateFormulaExpr(
                  expr,
                  createFormulaEvaluationContext({
                    columns,
                    valuesByColumnId,
                    seriesModeByColumnId,
                    subRowIndex: 0,
                  }),
                )
              : undefined,
          ),
        ],
        textOverflow,
      );
      if (tracksSeries) {
        seriesModeByColumnId.set(column.id, "scalar");
        valuesByColumnId.set(column.id, values);
      }
      return values;
    }
    const inferredSeriesMode: RowSeriesMode = formulaUsesSeriesAggregate(expr)
      ? "scalar"
      : height > 1 && formulaUsesExpandedRefs(expr, seriesModeByColumnId, columns)
        ? "expanded"
        : "scalar";
    const seriesMode: RowSeriesMode =
      column.expansion === "expand"
        ? "expanded"
        : column.expansion === "single"
          ? "scalar"
          : inferredSeriesMode;
    seriesModeByColumnId.set(column.id, seriesMode);
    const rowSeriesBoundsByColumnId = createRowSeriesBoundsByColumnId(
      seriesModeByColumnId,
      startingPhysicalRowIndex,
      height,
    );

    const values = clipCellDataText(
      seriesMode === "expanded"
        ? Array.from({ length: height }, (_, subRowIndex) =>
            resolveFormulaCell({
              column,
              columns,
              expr,
              formulaMode,
              tableName: excelTableName,
              ctx,
              rowIndex: startingPhysicalRowIndex + subRowIndex,
              referenceRowsByColumnId: createReferenceRowsByColumnId(
                seriesModeByColumnId,
                startingPhysicalRowIndex,
                subRowIndex,
              ),
              rowSeriesBoundsByColumnId,
              value:
                formulaMode === "excel-table"
                  ? evaluateFormulaExpr(
                      expr,
                      createFormulaEvaluationContext({
                        columns,
                        valuesByColumnId,
                        seriesModeByColumnId,
                        subRowIndex,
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
              formulaMode,
              tableName: excelTableName,
              ctx,
              rowIndex: startingPhysicalRowIndex,
              referenceRowsByColumnId: createReferenceRowsByColumnId(
                seriesModeByColumnId,
                startingPhysicalRowIndex,
                0,
              ),
              rowSeriesBoundsByColumnId,
              value:
                formulaMode === "excel-table"
                  ? evaluateFormulaExpr(
                      expr,
                      createFormulaEvaluationContext({
                        columns,
                        valuesByColumnId,
                        seriesModeByColumnId,
                        subRowIndex: 0,
                      }),
                    )
                  : undefined,
            }),
          ],
      textOverflow,
    );
    valuesByColumnId.set(column.id, values);
    return values;
  });
  const hyperlinksByColumn = columns.map((column) =>
    Array.from({ length: height }, (_, subRowIndex) =>
      resolveCellHyperlink({ column, row, rowIndex: sourceRowIndex, subRowIndex, ctx }),
    ),
  );
  const imagesByColumn = columns.map((_column, columnIndex) =>
    Array.from({ length: height }, (_, subRowIndex) =>
      subRowIndex === 0 ? resolvedCellsByColumn[columnIndex]!.image : undefined,
    ),
  );
  const imageUrlsByColumn = columns.map((_column, columnIndex) =>
    Array.from({ length: height }, (_, subRowIndex) =>
      subRowIndex === 0 ? resolvedCellsByColumn[columnIndex]!.imageUrl : undefined,
    ),
  );
  const notesByColumn = columns.some((column) => column.note !== undefined)
    ? columns.map((column, columnIndex) =>
        Array.from({ length: height }, (_, subRowIndex) =>
          // A single value is merged across the record's rows: its note goes on the first one.
          subRowIndex > 0 && (valuesByColumn[columnIndex]?.length ?? 0) <= 1
            ? undefined
            : resolveCellNote({
                column,
                row,
                rowIndex: sourceRowIndex,
                subRowIndex,
                value: valuesByColumn[columnIndex]?.[subRowIndex] ?? null,
                ctx,
              }),
        ),
      )
    : undefined;
  const stylesByRow = Array.from({ length: height }, (_, subRowIndex) =>
    columns.map((column) =>
      resolveColumnCellStyle({ column, ctx, row, rowIndex: sourceRowIndex, subRowIndex }),
    ),
  );
  const physicalRowHeights = Array.from({ length: height }, (_, subRowIndex) => {
    const rowValues = valuesByColumn.map((values) =>
      getCellPrimitiveValue(values[subRowIndex] ?? null),
    );
    const imageHeight = Math.max(
      ...imagesByColumn.map((images) =>
        images[subRowIndex] ? imageHeightToPoints(images[subRowIndex]!) : 0,
      ),
      ...imageUrlsByColumn.map((images) =>
        images[subRowIndex] ? imageUrlHeightToPoints(images[subRowIndex]!) : 0,
      ),
      0,
    );
    return Math.max(estimateRowHeight(rowValues, stylesByRow[subRowIndex]!), imageHeight);
  });

  return {
    row,
    sourceRowIndex,
    valuesByColumn,
    hyperlinksByColumn,
    imagesByColumn,
    imageUrlsByColumn,
    notesByColumn,
    height,
    physicalRowHeights,
    stylesByRow,
  } satisfies ExpandedRow<T>;
}

export function appendExpandedRowXml<T extends object>(params: {
  columns: ResolvedColumn<T>[];
  expandedRow: ExpandedRow<T>;
  startingRowIndex: number;
  columnOffset?: number;
  sharedStrings: SharedStringsCollector;
  stringMode?: "inline" | "shared";
  textOverflow?: TextOverflowPolicy;
  styleIndexesByRow?: number[][];
  rowHeight?: number;
  subRowGroups?: SubRowGroups;
  /** Font of a cell style, which rich text runs build on. */
  fontOfStyle?: (styleIndex: number | undefined) => FontStyle | undefined;
}) {
  const fragments: string[] = [];

  for (let subRowIndex = 0; subRowIndex < params.expandedRow.height; subRowIndex += 1) {
    const physicalRowIndex = params.startingRowIndex + subRowIndex;
    const cells = params.columns.map((column, columnIndex) =>
      serializeExpandedCell(
        physicalRowIndex,
        (params.columnOffset ?? 0) + columnIndex,
        params.expandedRow.valuesByColumn[columnIndex]?.[subRowIndex] ?? null,
        params.expandedRow.hyperlinksByColumn[columnIndex]?.[subRowIndex],
        params.sharedStrings,
        params.stringMode ?? "shared",
        params.styleIndexesByRow?.[subRowIndex]?.[columnIndex],
        params.textOverflow,
        params.fontOfStyle,
      ),
    );

    const rowHeight = Math.max(
      params.expandedRow.physicalRowHeights[subRowIndex] ?? 0,
      params.rowHeight ?? 0,
    );
    fragments.push(
      xmlElement(
        "row",
        {
          r: physicalRowIndex + 1,
          ht: rowHeight,
          customHeight: 1,
          ...worksheetRowOutlineAttributes(
            resolveSubRowOutline(params.subRowGroups, subRowIndex, params.expandedRow.height),
          ),
        },
        cells,
      ),
    );
  }

  return fragments.join("");
}

function serializeExpandedCell(
  row: number,
  column: number,
  value: CellData,
  hyperlink: PlannedHyperlink | undefined,
  sharedStrings: SharedStringsCollector,
  stringMode: "inline" | "shared",
  styleIndex?: number,
  textOverflow?: TextOverflowPolicy,
  fontOfStyle?: (styleIndex: number | undefined) => FontStyle | undefined,
) {
  if (typeof value === "string" && stringMode === "inline") {
    return serializeInlineStringCell(row, column, value, styleIndex, hyperlink, textOverflow);
  }

  return serializeCell(
    row,
    column,
    value,
    sharedStrings,
    styleIndex,
    hyperlink,
    textOverflow,
    fontOfStyle,
  );
}

export function updateColumnWidthStats<T extends object>(params: {
  columns: ResolvedColumn<T>[];
  expandedRow: ExpandedRow<T>;
  widths: Map<string, number>;
}) {
  params.columns.forEach((column, columnIndex) => {
    if (typeof column.width === "number") {
      params.widths.set(column.id, column.width);
      return;
    }
    const measured = Math.max(
      ...(params.expandedRow.valuesByColumn[columnIndex] ?? []).map((value) =>
        measurePrimitiveValue(getCellPrimitiveValue(value)),
      ),
      ...(params.expandedRow.imagesByColumn?.[columnIndex] ?? []).map((image) =>
        image ? imageWidthToColumnWidth(image) : 0,
      ),
      ...(params.expandedRow.imageUrlsByColumn?.[columnIndex] ?? []).map((image) =>
        image ? imageUrlWidthToColumnWidth(image) : 0,
      ),
      0,
    );
    const current = params.widths.get(column.id) ?? 0;
    params.widths.set(
      column.id,
      resolveColumnWidth({
        column,
        currentWidth: current,
        measuredWidth: measured,
      }),
    );
  });
}
