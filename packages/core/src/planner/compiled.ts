import {
  bigintCellValue,
  formulaCell,
  type FormulaError,
  getCellPrimitiveValue,
  type CellData,
} from "../cell-data";
import { isRichText } from "../rich-text";
import { toWallClockValue, type WallClock } from "../time-zone";
import type { PrimitiveCellValue, SchemaContext } from "../schema/builder";
import type { CellStyle, FontStyle } from "../styles/types";
import type { TableBodyStyles } from "../styles/body";
import type { SharedStringsCollector } from "../ooxml/shared-strings";
import { serializeCellAt, toColumnLetters } from "../ooxml/cells";
import { isNumericText } from "../ooxml/ignored-errors";
import { writeWorksheetRow, type WorksheetRowOutline } from "../ooxml/worksheet-parts";
import {
  clampRowHeight,
  countLines,
  estimateCellHeight,
  getDefaultRowHeight,
  measureNumberWithFormat,
  measurePrimitiveValue,
  parseNumberFormat,
  staticColumnNumFmt,
  type ParsedNumberFormat,
} from "./metrics";
import { withPaddingWidth } from "../styles/padding";
import { clipCellDataText } from "../workbook/internal/text-overflow";
import type { TextOverflowPolicy } from "../workbook/internal/limits";
import { compileSingleRowFormula, getTableFormulaExpr, invokeRowTransform } from "./cells";
import { evaluateFormulaExpr, type FormulaEvaluationContext } from "../formula/evaluate";
import { resolveFormulaScopeColumns } from "./formula-serialize";
import type { FormulaExpr } from "../formula/expr";
import type { FormulaTableResolver } from "../workbook/internal/cross-table";
import {
  assertNumericVisualValue,
  columnEvaluationOrder,
  resolveColumnCellStyle,
  type ResolvedColumn,
} from "./rows";

const DEFAULT_ROW_HEIGHT = getDefaultRowHeight();

const textEncoder = new TextEncoder();

export class XmlChunkWriter {
  private readonly slab = new Uint8Array(128 * 1024);
  private pos = 0;

  constructor(private readonly flushBytes = 64 * 1024) {}

  write(xml: string, out: { push(chunk: Uint8Array): void }) {
    const maxBytes = xml.length * 3;
    if (maxBytes > this.slab.length) {
      this.flush(out);
      out.push(textEncoder.encode(xml));
      return;
    }
    if (this.pos + maxBytes > this.slab.length) {
      this.flush(out);
    }
    this.pos += textEncoder.encodeInto(xml, this.slab.subarray(this.pos)).written;
    if (this.pos >= this.flushBytes) {
      this.flush(out);
    }
  }

  flush(out: { push(chunk: Uint8Array): void }) {
    if (this.pos === 0) return;
    out.push(this.slab.slice(0, this.pos));
    this.pos = 0;
  }
}

export interface CompiledColumn<T extends object> {
  readonly index: number;
  readonly id: string;
  readonly column: ResolvedColumn<T>;
  readonly colLetters: string;

  readonly accessorKind: "none" | "key" | "path" | "fn";
  readonly accessorKey: string | undefined;
  readonly accessorPath: string[] | undefined;
  readonly accessorFn: ((row: T, ctx: SchemaContext | undefined) => unknown) | undefined;

  readonly hasTransform: boolean;
  readonly defaultValue: unknown;
  readonly wallClock: WallClock | undefined;
  readonly checkNumericVisual: boolean;
  readonly hasFormula: boolean;
  readonly checkNumericText: boolean;

  readonly autoWidth: boolean;
  readonly minWidth: number | undefined;
  readonly maxWidth: number | undefined;
  readonly paddingWidth: number;
  readonly numFmt: string | null | undefined;
  readonly parsedNumFmt: ParsedNumberFormat | undefined;

  readonly isStaticStyle: boolean;
  readonly staticStyle: CellStyle | undefined;
  readonly staticLineHeight: number;

  styleNumIdx: number;
  styleStrIdx: number;
  styleBoolIdx: number;
  styleEmptyIdx: number;
  styleFNumIdx: number;
  styleFStrIdx: number;
  styleFBoolIdx: number;

  readonly expr: FormulaExpr<string, string> | undefined;
  readonly singleRowFormula: ((rowIndex: number) => string) | undefined;
}

export interface CompiledTable<T extends object> {
  readonly columns: CompiledColumn<T>[];
  readonly evalOrder: number[] | null;
  readonly hasFormulas: boolean;
  readonly canUseSingleRowFastPath: boolean;

  /** Pre-bound fast evaluation context for fallback formulas (reads flat `rowValues` array). */
  readonly transformedValues: unknown[];
  readonly rowValues: CellData[];
  readonly rowValueFn: (index: number) => CellData | undefined;
  readonly evalContext: FormulaEvaluationContext;
  /** Sets the declaration index of the formula currently being evaluated (for forward-ref gating). */
  setEvalDeclLimit(limit: number): void;

  /** Style attribute string cache (`index -> ' s="index"'`) to avoid template allocs. */
  styleAttrForIndex(index: number): string;
  /** Clears cached static style slots on batch rollback. */
  resetStyleCaches(): void;
}

const NOT_PLANNED_CELL = formulaCell("");

export function compileTable<T extends object>(params: {
  columns: ResolvedColumn<T>[];
  columnOffset?: number;
  formulaMode: "report" | "excel-table";
  excelTableName?: string;
  ctx?: SchemaContext;
  paddingWidths?: Map<string, number>;
  tables?: FormulaTableResolver;
}): CompiledTable<T> {
  const { columns, formulaMode, excelTableName, ctx, paddingWidths, tables } = params;
  const columnOffset = params.columnOffset ?? 0;
  const colCount = columns.length;
  const colIndexById = new Map<string, number>();
  const declIndexByCol = new Int32Array(colCount);
  for (let i = 0; i < colCount; i += 1) {
    colIndexById.set(columns[i]!.id, i);
    declIndexByCol[i] = columns[i]!.declarationIndex ?? i;
  }

  let hasFormulas = false;
  let hasImages = false;
  let hasHyperlinks = false;
  let hasNotes = false;
  let allSingleRowFormulasCompile = true;

  const compiled: CompiledColumn<T>[] = new Array(colCount);

  for (let i = 0; i < colCount; i += 1) {
    const column = columns[i]!;
    const hasFormula = column.formula !== undefined;
    const hasImage = column.image !== undefined;
    const hasHyperlink = column.hyperlink !== undefined;
    const hasNote = column.note !== undefined;
    if (hasFormula) hasFormulas = true;
    if (hasImage) hasImages = true;
    if (hasHyperlink) hasHyperlinks = true;
    if (hasNote) hasNotes = true;

    let accessorKind: CompiledColumn<T>["accessorKind"] = "none";
    let accessorKey: string | undefined;
    let accessorPath: string[] | undefined;
    let accessorFn: CompiledColumn<T>["accessorFn"];
    if (!hasFormula && column.accessor) {
      if (typeof column.accessor === "function") {
        accessorKind = "fn";
        accessorFn = column.accessor as CompiledColumn<T>["accessorFn"];
      } else {
        const key = String(column.accessor);
        if (key.includes(".")) {
          accessorKind = "path";
          accessorPath = key.split(".");
        } else {
          accessorKind = "key";
          accessorKey = key;
        }
      }
    }

    const fixedWidth = typeof column.width === "number" ? column.width : undefined;
    const autoWidth = fixedWidth === undefined && (column.autoWidth ?? true);
    const numFmt = staticColumnNumFmt(column);
    const parsedNumFmt = numFmt ? parseNumberFormat(numFmt) : undefined;

    const isStaticOwnStyle =
      typeof column.style !== "function" && typeof column.format !== "function";
    const isStaticStyle = isStaticOwnStyle && !column.rowStyle && !hasHyperlink;
    const staticStyle = isStaticStyle
      ? resolveColumnCellStyle({
          column,
          ctx,
          row: {} as T,
          rowIndex: 0,
          subRowIndex: 0,
        })
      : undefined;
    const staticLineHeight = estimateCellHeight(null, staticStyle);

    let expr: FormulaExpr<string, string> | undefined;
    let singleRowFormula: ((rowIndex: number) => string) | undefined;
    if (hasFormula) {
      expr = getTableFormulaExpr(columns, column, column.formula!, ctx);
      singleRowFormula = compileSingleRowFormula({
        column,
        columns,
        expr,
        formulaMode,
        tableName: excelTableName,
        tables,
      });
      if (!singleRowFormula) {
        allSingleRowFormulasCompile = false;
      }
    }

    compiled[i] = {
      index: i,
      id: column.id,
      column,
      colLetters: toColumnLetters(columnOffset + i),
      accessorKind,
      accessorKey,
      accessorPath,
      accessorFn,
      hasTransform: column.transform !== undefined,
      defaultValue: column.defaultValue,
      wallClock: column.wallClock,
      checkNumericVisual: Boolean(column.dataBar || column.colorScale || column.iconSet),
      hasFormula,
      checkNumericText: !column.errorIndicator && !hasFormula && !hasImage,
      autoWidth,
      minWidth: typeof column.minWidth === "number" ? column.minWidth : undefined,
      maxWidth: typeof column.maxWidth === "number" ? column.maxWidth : undefined,
      paddingWidth: paddingWidths?.get(column.id) ?? 0,
      numFmt,
      parsedNumFmt,
      isStaticStyle,
      staticStyle,
      staticLineHeight,
      styleNumIdx: -1,
      styleStrIdx: -1,
      styleBoolIdx: -1,
      styleEmptyIdx: -1,
      styleFNumIdx: -1,
      styleFStrIdx: -1,
      styleFBoolIdx: -1,
      expr,
      singleRowFormula,
    };
  }

  const rowValues: CellData[] = new Array(colCount);
  let evalDeclLimit = Number.MAX_SAFE_INTEGER;
  const evalOrder = columnEvaluationOrder(columns);
  const scopeColumnIndexes = new Map<string, number[]>();

  const evalContext: FormulaEvaluationContext = {
    getColumnValue(columnId: string): CellData {
      const idx = colIndexById.get(columnId);
      if (idx === undefined || declIndexByCol[idx]! >= evalDeclLimit) return NOT_PLANNED_CELL;
      return rowValues[idx] ?? null;
    },
    getColumnSeries(columnId: string): CellData[] {
      const idx = colIndexById.get(columnId);
      if (idx === undefined || declIndexByCol[idx]! >= evalDeclLimit) {
        return [NOT_PLANNED_CELL];
      }
      return [rowValues[idx] ?? null];
    },
    getScopeValues(scopeId: string): CellData[] {
      let indexes = scopeColumnIndexes.get(scopeId);
      if (!indexes) {
        indexes = resolveFormulaScopeColumns(columns, scopeId).map((col) =>
          colIndexById.get(col.id)!,
        );
        scopeColumnIndexes.set(scopeId, indexes);
      }
      const out: CellData[] = new Array(indexes.length);
      for (let i = 0; i < indexes.length; i += 1) {
        const idx = indexes[i]!;
        out[i] =
          declIndexByCol[idx]! >= evalDeclLimit ? NOT_PLANNED_CELL : (rowValues[idx] ?? null);
      }
      return out;
    },
    ...(tables ? { tables: tables.evaluator } : {}),
  };

  const styleAttrs: string[] = [""];
  const styleAttrForIndex = (index: number) => {
    if (index <= 0) return "";
    let attr = styleAttrs[index];
    if (attr === undefined) {
      attr = ` s="${index}"`;
      styleAttrs[index] = attr;
    }
    return attr;
  };

  return {
    columns: compiled,
    evalOrder,
    hasFormulas,
    canUseSingleRowFastPath:
      !hasImages && !hasHyperlinks && !hasNotes && allSingleRowFormulasCompile,
    transformedValues: [],
    rowValues,
    rowValueFn: (index: number) => rowValues[index],
    evalContext,
    setEvalDeclLimit(limit: number) {
      evalDeclLimit = limit;
    },
    styleAttrForIndex,
    resetStyleCaches() {
      for (let i = 0; i < compiled.length; i += 1) {
        const col = compiled[i]!;
        col.styleNumIdx = -1;
        col.styleStrIdx = -1;
        col.styleBoolIdx = -1;
        col.styleEmptyIdx = -1;
        col.styleFNumIdx = -1;
        col.styleFStrIdx = -1;
        col.styleFBoolIdx = -1;
      }
    },
  };
}

/** Reads a column's raw accessor value without allocating intermediate path arrays. */
function readCompiledAccessor<T extends object>(
  col: CompiledColumn<T>,
  row: T,
  ctx: SchemaContext | undefined,
): unknown {
  switch (col.accessorKind) {
    case "key":
      return row && typeof row === "object"
        ? (row as Record<string, unknown>)[col.accessorKey!]
        : undefined;
    case "fn": {
      const read = col.accessorFn!;
      return read(row, ctx);
    }
    case "path": {
      let cur: unknown = row;
      const segments = col.accessorPath!;
      for (let i = 0; i < segments.length; i += 1) {
        if (cur == null || typeof cur !== "object") return undefined;
        cur = (cur as Record<string, unknown>)[segments[i]!];
      }
      return cur;
    }
    default:
      return undefined;
  }
}

/** Measures a single cell's display width using the column's pre-parsed number/date format. */
export function measureCompiledValue<T extends object>(
  col: CompiledColumn<T>,
  value: CellData,
): number {
  const primitive = getCellPrimitiveValue(value);
  if (primitive == null) return 0;
  const measured =
    typeof primitive === "number" && col.parsedNumFmt
      ? measureNumberWithFormat(primitive, col.parsedNumFmt)
      : measurePrimitiveValue(primitive, col.numFmt);
  return withPaddingWidth(measured, value, col.paddingWidth);
}

/** Updates column width in `widths[colIndex]` with O(1) short-circuiting once fixed or capped. */
export function updateCompiledColumnWidth<T extends object>(
  col: CompiledColumn<T>,
  value: CellData,
  widths: Float64Array,
  widthCapped: Uint8Array,
) {
  const idx = col.index;
  if (widthCapped[idx]) return;
  let next = widths[idx]!;
  if (col.autoWidth) {
    const measured = measureCompiledValue(col, value);
    if (measured > next) next = measured;
  }
  if (col.maxWidth !== undefined && next >= col.maxWidth) {
    next = col.maxWidth;
    if (col.minWidth === undefined || col.maxWidth >= col.minWidth) {
      widthCapped[idx] = 1;
    }
  }
  if (col.minWidth !== undefined && next < col.minWidth) {
    next = col.minWidth;
  }
  widths[idx] = next;
}

/**
 * Resolves a static column's style index, caching once per value padding kind without allocating
 * wrapper objects on the hot path.
 */
export function resolveStaticColumnStyleIndex<T extends object>(
  col: CompiledColumn<T>,
  value: CellData,
  bodyStyles: TableBodyStyles,
  rowValue: (index: number) => CellData | undefined,
): number {
  if (value === null || value === undefined) {
    if (col.styleEmptyIdx < 0) {
      col.styleEmptyIdx = bodyStyles.resolve(col.index, { style: col.staticStyle, value });
    }
    return col.styleEmptyIdx;
  }
  if (typeof value === "number" || value instanceof Date) {
    if (col.styleNumIdx < 0) {
      col.styleNumIdx = bodyStyles.resolve(col.index, { style: col.staticStyle, value });
    }
    return col.styleNumIdx;
  }
  if (typeof value === "string" || isRichText(value)) {
    if (col.styleStrIdx < 0) {
      col.styleStrIdx = bodyStyles.resolve(col.index, { style: col.staticStyle, value });
    }
    return col.styleStrIdx;
  }
  if (typeof value === "boolean") {
    if (col.styleBoolIdx < 0) {
      col.styleBoolIdx = bodyStyles.resolve(col.index, { style: col.staticStyle, value });
    }
    return col.styleBoolIdx;
  }
  const cached = value.value;
  if (cached === null || cached === undefined) {
    return bodyStyles.resolve(col.index, { style: col.staticStyle, value, rowValue });
  }
  const cKind = typeof cached;
  if (cKind === "number" || cached instanceof Date) {
    if (col.styleFNumIdx < 0) {
      col.styleFNumIdx = bodyStyles.resolve(col.index, { style: col.staticStyle, value });
    }
    return col.styleFNumIdx;
  }
  if (cKind === "string") {
    if (col.styleFStrIdx < 0) {
      col.styleFStrIdx = bodyStyles.resolve(col.index, { style: col.staticStyle, value });
    }
    return col.styleFStrIdx;
  }
  if (cKind === "boolean") {
    if (col.styleFBoolIdx < 0) {
      col.styleFBoolIdx = bodyStyles.resolve(col.index, { style: col.staticStyle, value });
    }
    return col.styleFBoolIdx;
  }
  return bodyStyles.resolve(col.index, { style: col.staticStyle, value, rowValue });
}

export function readTransformedValue<T extends object>(
  column: CompiledColumn<T>,
  row: T,
  rowIndex: number,
  ctx: SchemaContext | undefined,
) {
  const value = readCompiledAccessor(column, row, ctx);
  return column.hasTransform
    ? invokeRowTransform({ ctx, row, rowIndex, transform: column.column.transform!, value })
    : (value ?? column.defaultValue ?? null);
}

export function tryEvaluateSingleRow<T extends object>(params: {
  compiled: CompiledTable<T>;
  preparedColumns?: unknown[][];
  row: T;
  logicalRowIndex: number;
  formulaRowIndex: number;
  ctx: SchemaContext | undefined;
  textOverflow: TextOverflowPolicy | undefined;
  storeFormulaValues: boolean;
}): boolean {
  const { compiled, row, logicalRowIndex, formulaRowIndex, ctx, textOverflow, storeFormulaValues } =
    params;
  const cols = compiled.columns;
  const colCount = cols.length;
  const rowValues = compiled.rowValues;

  for (let i = 0; i < colCount; i += 1) {
    const col = cols[i]!;
    if (col.hasFormula) {
      rowValues[i] = null;
      continue;
    }
    const transformed = params.preparedColumns
      ? params.preparedColumns[i]![logicalRowIndex]
      : readTransformedValue(col, row, logicalRowIndex, ctx);

    compiled.transformedValues[i] = transformed;
    let cellVal: CellData;
    if (Array.isArray(transformed)) {
      if (transformed.length !== 1) {
        compiled.transformedValues.length = i + 1;
        return false;
      }
      const item = transformed[0];
      cellVal =
        typeof item === "bigint"
          ? bigintCellValue(item)
          : col.wallClock
            ? toWallClockValue(item as CellData, col.wallClock)
            : (item as CellData);
    } else {
      cellVal =
        typeof transformed === "bigint"
          ? bigintCellValue(transformed)
          : col.wallClock
            ? toWallClockValue(transformed as CellData, col.wallClock)
            : (transformed as CellData);
    }

    if (col.checkNumericVisual) {
      assertNumericVisualValue(col.column, cellVal);
    }
    if (textOverflow === "truncate") {
      if (typeof cellVal === "string" && cellVal.length > 32_767) {
        cellVal = clipCellDataText([cellVal], textOverflow)[0]!;
      } else if (isRichText(cellVal) && cellVal.text.length > 32_767) {
        cellVal = clipCellDataText([cellVal], textOverflow)[0]!;
      }
    }
    rowValues[i] = cellVal;
  }

  if (compiled.hasFormulas) {
    const order = compiled.evalOrder;
    for (let k = 0; k < colCount; k += 1) {
      const i = order ? order[k]! : k;
      const col = cols[i]!;
      if (!col.hasFormula) continue;
      let cached: PrimitiveCellValue | FormulaError | undefined;
      if (storeFormulaValues) {
        compiled.setEvalDeclLimit(col.column.declarationIndex ?? i);
        cached = evaluateFormulaExpr(col.expr!, compiled.evalContext);
      }
      let fCell: CellData = formulaCell(col.singleRowFormula!(formulaRowIndex), cached);
      if (
        textOverflow === "truncate" &&
        typeof fCell.value === "string" &&
        fCell.value.length > 32_767
      ) {
        fCell = clipCellDataText([fCell], textOverflow)[0]!;
      }
      rowValues[i] = fCell;
    }
  }

  return true;
}

/**
 * Serializes a single-row record (already evaluated into `compiled.rowValues[]`) directly into one
 * `<row ...>...</row>` string while updating column widths and numeric-text flags in the same pass.
 */
export function serializeCompiledSingleRow<T extends object>(params: {
  compiled: CompiledTable<T>;
  row: T;
  logicalRowIndex: number;
  sheetRowNumber: number;
  ctx: SchemaContext | undefined;
  sharedStrings: SharedStringsCollector;
  bodyStyles: TableBodyStyles;
  textOverflow: TextOverflowPolicy | undefined;
  defaultRowHeight: number;
  outline?: WorksheetRowOutline;
  widths: Float64Array;
  widthCapped: Uint8Array;
  numericTextFlags: Uint8Array;
  measureFormulas: boolean;
  fontOfStyle?: (styleIndex: number | undefined) => FontStyle | undefined;
}): string {
  const {
    compiled,
    row,
    logicalRowIndex,
    sheetRowNumber,
    ctx,
    sharedStrings,
    bodyStyles,
    textOverflow,
    defaultRowHeight,
    outline,
    widths,
    widthCapped,
    numericTextFlags,
    measureFormulas,
    fontOfStyle,
  } = params;

  const cols = compiled.columns;
  const colCount = cols.length;
  const rowValues = compiled.rowValues;
  const rowValueFn = compiled.rowValueFn;

  let rowHeight = defaultRowHeight > DEFAULT_ROW_HEIGHT ? defaultRowHeight : DEFAULT_ROW_HEIGHT;
  let cells = "";

  for (let i = 0; i < colCount; i += 1) {
    const col = cols[i]!;
    const value = rowValues[i] ?? null;

    if (!widthCapped[i]) {
      updateCompiledColumnWidth(
        col,
        col.hasFormula && !measureFormulas ? null : value,
        widths,
        widthCapped,
      );
    }

    if (col.checkNumericText && !numericTextFlags[i] && typeof value === "string") {
      if (isNumericText(value)) numericTextFlags[i] = 1;
    }

    let styleIndex: number;
    if (col.isStaticStyle) {
      styleIndex = resolveStaticColumnStyleIndex(col, value, bodyStyles, rowValueFn);
      const primitive = getCellPrimitiveValue(value);
      if (typeof primitive === "string" && primitive.includes("\n")) {
        rowHeight = Math.max(rowHeight, countLines(primitive) * col.staticLineHeight);
      } else if (col.staticLineHeight > rowHeight) {
        rowHeight = col.staticLineHeight;
      }
    } else {
      const dynStyle = resolveColumnCellStyle({
        column: col.column,
        ctx,
        row,
        rowIndex: logicalRowIndex,
        subRowIndex: 0,
      });
      styleIndex = bodyStyles.resolve(i, { style: dynStyle, value, rowValue: rowValueFn });
      rowHeight = Math.max(rowHeight, estimateCellHeight(getCellPrimitiveValue(value), dynStyle));
    }

    cells += serializeCellAt(
      sheetRowNumber,
      col.colLetters,
      value,
      sharedStrings,
      compiled.styleAttrForIndex(styleIndex),
      styleIndex,
      textOverflow,
      fontOfStyle,
    );
  }

  return writeWorksheetRow(sheetRowNumber, clampRowHeight(rowHeight), cells, outline);
}

/** Initializes `Float64Array` widths and `Uint8Array` capped flags from `CompiledTable` & header widths. */
export function initCompiledWidthState<T extends object>(
  columns: ResolvedColumn<T>[],
  initialWidths: Map<string, number>,
) {
  const colCount = columns.length;
  const widths = new Float64Array(colCount);
  const widthCapped = new Uint8Array(colCount);
  const numericTextFlags = new Uint8Array(colCount);

  for (let i = 0; i < colCount; i += 1) {
    const col = columns[i]!;
    if (col.width !== undefined) {
      widths[i] = col.width;
      widthCapped[i] = 1;
    } else {
      widths[i] = initialWidths.get(col.id) ?? 0;
    }
  }

  return { widths, widthCapped, numericTextFlags };
}
