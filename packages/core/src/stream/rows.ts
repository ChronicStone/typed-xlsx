import {
  mapColumnsInEvaluationOrder,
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
import type { FormulaTableResolver } from "../workbook/internal/cross-table";
import type { TextOverflowPolicy } from "../workbook/internal/limits";
import { clipCellDataText } from "../workbook/internal/text-overflow";
import { serializeCell } from "../ooxml/cells";
import {
  resolveSubRowOutline,
  writeWorksheetRow,
  type SubRowGroups,
} from "../ooxml/worksheet-parts";
import { resolveAccessor } from "../core/accessor";
import {
  clampRowHeight,
  estimateRowHeight,
  measurePrimitiveValue,
  resolveColumnWidth,
  staticColumnNumFmt,
} from "../planner/metrics";
import { withPaddingWidth } from "../styles/padding";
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
import { rowGroupRecordOutline, type RowGroupLayout } from "../row-groups/plan";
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
} from "../planner/cells";

interface ExpandedRow<T extends object> {
  row: T;
  sourceRowIndex: number;
  valuesByColumn: CellData[][];
  hyperlinksByColumn?: Array<Array<PlannedHyperlink | undefined>>;
  imagesByColumn?: Array<Array<PlannedImage | undefined>>;
  imageUrlsByColumn?: Array<Array<PlannedImageUrl | undefined>>;
  notesByColumn?: Array<Array<ResolvedCellNote | undefined>>;
  height: number;
  physicalRowHeights: number[];
  stylesByRow: Array<Array<CellStyle | undefined>>;
}

type SingleRowFormula = ((rowIndex: number) => string) | undefined;

const singleRowFormulaCache = new WeakMap<
  object,
  {
    ctx: SchemaContext | undefined;
    byColumnId: Map<string, SingleRowFormula>;
    /** Whether every formula column compiled, so one-row records need no series maps. */
    allSingleRow?: boolean;
  }
>();

// One stream table keeps one `columns` array and one context for all its rows, like the formula
// expressions `getTableFormulaExpr` keeps.
function getTableFormulaEntry<T extends object>(
  columns: ResolvedColumn<T>[],
  ctx: SchemaContext | undefined,
) {
  let entry = singleRowFormulaCache.get(columns);
  if (!entry || entry.ctx !== ctx) {
    entry = { ctx, byColumnId: new Map() };
    singleRowFormulaCache.set(columns, entry);
  }
  return entry;
}

// The formula mode and table name are fixed for a table, like its columns.
function getTableSingleRowFormula<T extends object>(
  columns: ResolvedColumn<T>[],
  column: ResolvedColumn<T>,
  expr: FormulaExpr<string, string>,
  ctx: SchemaContext | undefined,
  formulaMode: "report" | "excel-table",
  tableName: string | undefined,
  tables?: FormulaTableResolver,
): SingleRowFormula {
  const entry = getTableFormulaEntry(columns, ctx);
  if (!entry.byColumnId.has(column.id)) {
    entry.byColumnId.set(
      column.id,
      compileSingleRowFormula({ column, columns, expr, formulaMode, tableName, tables }),
    );
  }
  return entry.byColumnId.get(column.id);
}

function tableFormulasAllCompile<T extends object>(
  columns: ResolvedColumn<T>[],
  ctx: SchemaContext | undefined,
  formulaMode: "report" | "excel-table",
  tableName: string | undefined,
  tables?: FormulaTableResolver,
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
        tables,
      ) !== undefined,
  );
  return entry.allSingleRow;
}

/** Which per-cell extras a table's columns use, so rows skip the work for the others. */
const columnFeaturesCache = new WeakMap<
  object,
  { hyperlinks: boolean; images: boolean; notes: boolean; formulas: boolean }
>();

function getColumnFeatures<T extends object>(columns: ResolvedColumn<T>[]) {
  let features = columnFeaturesCache.get(columns);
  if (!features) {
    features = {
      hyperlinks: columns.some((column) => column.hyperlink !== undefined),
      images: columns.some((column) => column.image !== undefined),
      notes: columns.some((column) => column.note !== undefined),
      formulas: columns.some((column) => column.formula !== undefined),
    };
    columnFeaturesCache.set(columns, features);
  }
  return features;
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
  storeFormulaValues = formulaMode === "excel-table",
  tables?: FormulaTableResolver,
  transformedValues?: readonly unknown[],
) {
  let height = 1;
  const features = getColumnFeatures(columns);
  const resolvedCellsByColumn = columns.map((column, index) => {
    const prepared = transformedValues && index < transformedValues.length;
    const rawValue =
      prepared || column.formula
        ? undefined
        : column.accessor
          ? resolveAccessor(row, column.accessor, ctx)
          : undefined;
    const transformed = prepared
      ? transformedValues[index]
      : column.transform
        ? invokeRowTransform({
            row,
            rowIndex: sourceRowIndex,
            transform: column.transform,
            value: rawValue,
            ctx,
          })
        : ((rawValue ?? column.defaultValue ?? null) as PrimitiveCellValue | PrimitiveCellValue[]);
    const image = column.image
      ? resolveColumnImage({
          column,
          row,
          rowIndex: sourceRowIndex,
          subRowIndex: 0,
          sourceValue: rawValue,
          ctx,
        })
      : undefined;
    const imageUrl = column.image
      ? resolveColumnImageUrl({
          column,
          row,
          rowIndex: sourceRowIndex,
          subRowIndex: 0,
          sourceValue: rawValue,
          ctx,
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
    height = Math.max(height, values.length);
    return { image, imageUrl, values };
  });
  // Records that fill one row use compiled formulas. The series maps then only serve stored
  // formula values, evaluated from the row's values, and formulas that did not compile, which are
  // serialized row by row.
  const singleRow = height === 1;
  const tracksSeries =
    features.formulas &&
    (!singleRow ||
      storeFormulaValues ||
      !tableFormulasAllCompile(columns, ctx, formulaMode, excelTableName, tables));
  const seriesModeByColumnId = tracksSeries ? new Map<string, RowSeriesMode>() : undefined;
  const valuesByColumnId = tracksSeries ? new Map<string, CellData[]>() : undefined;
  const valuesByColumn = !features.formulas
    ? resolvedCellsByColumn.map((cell) => cell.values)
    : mapColumnsInEvaluationOrder(columns, (column, columnIndex) => {
        if (!column.formula) {
          const values = resolvedCellsByColumn[columnIndex]!.values;
          if (tracksSeries) {
            seriesModeByColumnId!.set(
              column.id,
              values.length > 1 || column.sparkline ? "expanded" : "scalar",
            );
            valuesByColumnId!.set(column.id, values);
          }
          return values;
        }

        const expr = getTableFormulaExpr(columns, column, column.formula, ctx);
        const singleRowFormula = singleRow
          ? getTableSingleRowFormula(
              columns,
              column,
              expr,
              ctx,
              formulaMode,
              excelTableName,
              tables,
            )
          : undefined;
        if (singleRowFormula) {
          const values = clipCellDataText(
            [
              formulaCell(
                singleRowFormula(startingPhysicalRowIndex),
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
          if (tracksSeries) {
            seriesModeByColumnId!.set(column.id, "scalar");
            valuesByColumnId!.set(column.id, values);
          }
          return values;
        }
        const inferredSeriesMode: RowSeriesMode = formulaUsesSeriesAggregate(expr)
          ? "scalar"
          : height > 1 && formulaUsesExpandedRefs(expr, seriesModeByColumnId!, columns)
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
                  tables,
                  ctx,
                  rowIndex: startingPhysicalRowIndex + subRowIndex,
                  referenceRowsByColumnId: createReferenceRowsByColumnId(
                    seriesModeByColumnId!,
                    startingPhysicalRowIndex,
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
                  formulaMode,
                  tableName: excelTableName,
                  tables,
                  ctx,
                  rowIndex: startingPhysicalRowIndex,
                  referenceRowsByColumnId: createReferenceRowsByColumnId(
                    seriesModeByColumnId!,
                    startingPhysicalRowIndex,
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
        valuesByColumnId!.set(column.id, values);
        return values;
      });
  const hyperlinksByColumn = features.hyperlinks
    ? columns.map((column) =>
        Array.from({ length: height }, (_, subRowIndex) =>
          resolveCellHyperlink({ column, row, rowIndex: sourceRowIndex, subRowIndex, ctx }),
        ),
      )
    : undefined;
  const imagesByColumn = features.images
    ? columns.map((_column, columnIndex) =>
        Array.from({ length: height }, (_, subRowIndex) =>
          subRowIndex === 0 ? resolvedCellsByColumn[columnIndex]!.image : undefined,
        ),
      )
    : undefined;
  const imageUrlsByColumn = features.images
    ? columns.map((_column, columnIndex) =>
        Array.from({ length: height }, (_, subRowIndex) =>
          subRowIndex === 0 ? resolvedCellsByColumn[columnIndex]!.imageUrl : undefined,
        ),
      )
    : undefined;
  const notesByColumn = features.notes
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
    const imageHeight =
      imagesByColumn && imageUrlsByColumn
        ? Math.max(
            ...imagesByColumn.map((images) =>
              images[subRowIndex] ? imageHeightToPoints(images[subRowIndex]!) : 0,
            ),
            ...imageUrlsByColumn.map((images) =>
              images[subRowIndex] ? imageUrlHeightToPoints(images[subRowIndex]!) : 0,
            ),
            0,
          )
        : 0;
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
  textOverflow?: TextOverflowPolicy;
  styleIndexesByRow?: number[][];
  rowHeight?: number;
  subRowGroups?: SubRowGroups;
  /** Outline levels of a grouped table, which nest the record under its groups. */
  rowGroups?: Pick<RowGroupLayout, "levels" | "collapsed" | "subRows">;
  /** Font of a cell style, which rich text runs build on. */
  fontOfStyle?: (styleIndex: number | undefined) => FontStyle | undefined;
}) {
  const fragments: string[] = [];

  for (let subRowIndex = 0; subRowIndex < params.expandedRow.height; subRowIndex += 1) {
    const physicalRowIndex = params.startingRowIndex + subRowIndex;
    let cells = "";
    for (let columnIndex = 0; columnIndex < params.columns.length; columnIndex += 1) {
      cells += serializeCell(
        physicalRowIndex,
        (params.columnOffset ?? 0) + columnIndex,
        params.expandedRow.valuesByColumn[columnIndex]?.[subRowIndex] ?? null,
        params.sharedStrings,
        params.styleIndexesByRow?.[subRowIndex]?.[columnIndex],
        params.expandedRow.hyperlinksByColumn?.[columnIndex]?.[subRowIndex],
        params.textOverflow,
        params.fontOfStyle,
      );
    }

    const rowHeight = clampRowHeight(
      Math.max(params.expandedRow.physicalRowHeights[subRowIndex] ?? 0, params.rowHeight ?? 0),
    );
    fragments.push(
      writeWorksheetRow(
        physicalRowIndex + 1,
        rowHeight,
        cells,
        params.rowGroups
          ? rowGroupRecordOutline(params.rowGroups, subRowIndex, params.expandedRow.height)
          : resolveSubRowOutline(params.subRowGroups, subRowIndex, params.expandedRow.height),
      ),
    );
  }

  return fragments.join("");
}

export function updateColumnWidthStats<T extends object>(params: {
  columns: ResolvedColumn<T>[];
  expandedRow: ExpandedRow<T>;
  widths: Map<string, number>;
  /** Extra width, by column id, that cell padding takes. */
  paddingWidths?: Map<string, number>;
}) {
  params.columns.forEach((column, columnIndex) => {
    if (typeof column.width === "number") {
      params.widths.set(column.id, column.width);
      return;
    }
    const current = params.widths.get(column.id) ?? 0;
    if (
      typeof column.maxWidth === "number" &&
      current === column.maxWidth &&
      (typeof column.minWidth !== "number" || column.maxWidth >= column.minWidth)
    ) {
      return;
    }
    const paddingWidth = params.paddingWidths?.get(column.id) ?? 0;
    const numFmt = staticColumnNumFmt(column);
    // Runs for every cell, so it loops rather than spreading into Math.max.
    let measured = 0;
    for (const value of params.expandedRow.valuesByColumn[columnIndex] ?? []) {
      measured = Math.max(
        measured,
        withPaddingWidth(
          measurePrimitiveValue(getCellPrimitiveValue(value), numFmt),
          value,
          paddingWidth,
        ),
      );
    }
    for (const image of params.expandedRow.imagesByColumn?.[columnIndex] ?? []) {
      if (image) measured = Math.max(measured, imageWidthToColumnWidth(image));
    }
    for (const image of params.expandedRow.imageUrlsByColumn?.[columnIndex] ?? []) {
      if (image) measured = Math.max(measured, imageUrlWidthToColumnWidth(image));
    }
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
