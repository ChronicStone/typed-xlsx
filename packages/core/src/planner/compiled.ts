import {
  bigintCellValue,
  formulaCell,
  type FormulaError,
  getCellPrimitiveValue,
  isFormulaCell,
  type CellData,
} from "../cell-data";
import { isRichText } from "../rich-text";
import { toExcelSerial } from "../excel-date";
import { toWallClockValue, type WallClock } from "../time-zone";
import type { PrimitiveCellValue, SchemaContext } from "../schema/builder";
import type { CellStyle, FontStyle } from "../styles/types";
import type { TableBodyStyles } from "../styles/body";
import type { SharedStringsCollector } from "../ooxml/shared-strings";
import { serializeCellAt, toColumnLetters } from "../ooxml/cells";
import { isNumericText } from "../ooxml/ignored-errors";
import { type WorksheetRowOutline } from "../ooxml/worksheet-parts";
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
const EXCEL_MIN_DATE_MS = Date.UTC(1900, 0, 1);
const EXCEL_MAX_DATE_MS = Date.UTC(9999, 11, 31, 23, 59, 59, 999);
const UNICODE_SPACE = /\s/;

const textEncoder = new TextEncoder();
const nodeBuffer = (
  globalThis as {
    Buffer?: {
      from?: (value: string, encoding: "utf8") => Uint8Array;
      allocUnsafe?: (size: number) => Uint8Array;
    };
  }
).Buffer;
const nodeBufferFrom =
  typeof nodeBuffer?.from === "function" ? nodeBuffer.from.bind(nodeBuffer) : undefined;
const allocBytes: (size: number) => Uint8Array =
  typeof nodeBuffer?.allocUnsafe === "function"
    ? (size) => nodeBuffer.allocUnsafe!(size)
    : (size) => new Uint8Array(size);

export function encodeUtf8(value: string): Uint8Array {
  return nodeBufferFrom ? nodeBufferFrom(value, "utf8") : textEncoder.encode(value);
}

function isSpaceCode(code: number, value: string, index: number) {
  if (code <= 32) return code === 32 || (code >= 9 && code <= 13);
  return code >= 160 && UNICODE_SPACE.test(value[index]!);
}

function isHexCode(code: number) {
  return (code >= 48 && code <= 57) || (code >= 65 && code <= 70) || (code >= 97 && code <= 102);
}

/**
 * Streams worksheet XML directly into UTF-8 byte chunks without building intermediate row/cell
 * ConsString trees or flattening large JS strings before encoding.
 */
export class XmlChunkWriter {
  private buf: Uint8Array;
  private pos = 0;
  private readonly capacity: number;

  constructor(private readonly flushBytes = 64 * 1024) {
    this.capacity = Math.max(flushBytes + 64 * 1024, 128 * 1024);
    this.buf = allocBytes(this.capacity);
  }

  private ensure(extra: number) {
    if (this.pos + extra <= this.buf.length) return;
    let nextCap = this.buf.length * 2;
    while (nextCap < this.pos + extra) nextCap *= 2;
    const grown = allocBytes(nextCap);
    grown.set(this.buf.subarray(0, this.pos));
    this.buf = grown;
  }

  writeAscii(str: string) {
    const len = str.length;
    this.ensure(len);
    this.pos = writeAsciiTo(this.buf, this.pos, str);
  }

  writeUtf8(str: string) {
    const len = str.length;
    if (len === 0) return;
    this.ensure(len * 3);
    const buf = this.buf;
    let p = this.pos;
    for (let i = 0; i < len; i += 1) {
      const c = str.charCodeAt(i);
      if (c < 0x80) {
        buf[p++] = c;
      } else if (c < 0x800) {
        buf[p++] = 0xc0 | (c >> 6);
        buf[p++] = 0x80 | (c & 0x3f);
      } else if (c >= 0xd800 && c <= 0xdbff) {
        if (i + 1 < len) {
          const next = str.charCodeAt(i + 1);
          if (next >= 0xdc00 && next <= 0xdfff) {
            i += 1;
            const cp = 0x10000 + ((c - 0xd800) << 10) + (next - 0xdc00);
            buf[p++] = 0xf0 | (cp >> 18);
            buf[p++] = 0x80 | ((cp >> 12) & 0x3f);
            buf[p++] = 0x80 | ((cp >> 6) & 0x3f);
            buf[p++] = 0x80 | (cp & 0x3f);
            continue;
          }
        }
        buf[p++] = 0xef;
        buf[p++] = 0xbf;
        buf[p++] = 0xbd;
      } else if (c >= 0xdc00 && c <= 0xdfff) {
        buf[p++] = 0xef;
        buf[p++] = 0xbf;
        buf[p++] = 0xbd;
      } else {
        buf[p++] = 0xe0 | (c >> 12);
        buf[p++] = 0x80 | ((c >> 6) & 0x3f);
        buf[p++] = 0x80 | (c & 0x3f);
      }
    }
    this.pos = p;
  }

  write(xml: string, out: { push(chunk: Uint8Array): void }) {
    this.writeUtf8(xml);
    if (this.pos >= this.flushBytes) {
      this.flush(out);
    }
  }

  maybeFlush(out: { push(chunk: Uint8Array): void }) {
    if (this.pos >= this.flushBytes) {
      this.flush(out);
    }
  }

  flush(out: { push(chunk: Uint8Array): void }) {
    if (this.pos === 0) return;
    if (this.pos >= this.buf.length >>> 2) {
      out.push(this.buf.subarray(0, this.pos));
      this.buf = allocBytes(this.capacity);
    } else {
      const copy = allocBytes(this.pos);
      copy.set(this.buf.subarray(0, this.pos));
      out.push(copy);
      if (this.buf.length > this.capacity) {
        this.buf = allocBytes(this.capacity);
      }
    }
    this.pos = 0;
  }

  discard() {
    this.pos = 0;
    if (this.buf.length > this.capacity) {
      this.buf = allocBytes(this.capacity);
    }
  }

  /** Fast inline cell writers that batch `ensure()` checks per cell instead of per token. */
  writeRowOpen(rowNumber: number, height: number, outline?: WorksheetRowOutline) {
    this.ensure(96);
    const buf = this.buf;
    let p = writeAsciiTo(buf, this.pos, '<row r="');
    p = writeUintTo(buf, p, rowNumber);
    p = writeAsciiTo(buf, p, '" ht="');
    p = writeNumberTo(buf, p, height);
    p = writeAsciiTo(buf, p, '" customHeight="1"');
    if (outline) {
      if (outline.hidden) p = writeAsciiTo(buf, p, ' hidden="1"');
      if (outline.level > 0) {
        p = writeAsciiTo(buf, p, ' outlineLevel="');
        p = writeUintTo(buf, p, outline.level);
        buf[p++] = 34;
      }
      if (outline.collapsed) p = writeAsciiTo(buf, p, ' collapsed="1"');
    }
    buf[p++] = 62;
    this.pos = p;
  }

  writeEmptyCell(cellOpen: string, rowNumber: number, styleAttr: string) {
    this.ensure(cellOpen.length + styleAttr.length + 16);
    const buf = this.buf;
    let p = writeAsciiTo(buf, this.pos, cellOpen);
    p = writeUintTo(buf, p, rowNumber);
    buf[p++] = 34;
    if (styleAttr) p = writeAsciiTo(buf, p, styleAttr);
    buf[p++] = 47;
    buf[p++] = 62;
    this.pos = p;
  }

  writeNumberCell(cellOpen: string, rowNumber: number, styleAttr: string, value: number) {
    this.ensure(cellOpen.length + styleAttr.length + 52);
    const buf = this.buf;
    let p = writeAsciiTo(buf, this.pos, cellOpen);
    p = writeUintTo(buf, p, rowNumber);
    buf[p++] = 34;
    if (styleAttr) p = writeAsciiTo(buf, p, styleAttr);
    p = writeAsciiTo(buf, p, "><v>");
    p = writeNumberTo(buf, p, value);
    p = writeAsciiTo(buf, p, "</v></c>");
    this.pos = p;
  }

  writeSharedStringCell(cellOpen: string, rowNumber: number, styleAttr: string, idx: number) {
    this.ensure(cellOpen.length + styleAttr.length + 40);
    const buf = this.buf;
    let p = writeAsciiTo(buf, this.pos, cellOpen);
    p = writeUintTo(buf, p, rowNumber);
    buf[p++] = 34;
    if (styleAttr) p = writeAsciiTo(buf, p, styleAttr);
    p = writeAsciiTo(buf, p, ' t="s"><v>');
    p = writeUintTo(buf, p, idx);
    p = writeAsciiTo(buf, p, "</v></c>");
    this.pos = p;
  }

  writeInlineStringCell(cellOpen: string, rowNumber: number, styleAttr: string, value: string) {
    const len = value.length;
    this.ensure(cellOpen.length + styleAttr.length + len * 6 + 72);
    const buf = this.buf;
    let p = writeAsciiTo(buf, this.pos, cellOpen);
    p = writeUintTo(buf, p, rowNumber);
    p = writeAsciiTo(buf, p, '" t="inlineStr"');
    if (styleAttr) p = writeAsciiTo(buf, p, styleAttr);
    if (len === 0) {
      p = writeAsciiTo(buf, p, "><is><t></t></is></c>");
      this.pos = p;
      return;
    }
    const preserve =
      isSpaceCode(value.charCodeAt(0), value, 0) ||
      isSpaceCode(value.charCodeAt(len - 1), value, len - 1) ||
      value.indexOf("\n") !== -1 ||
      value.indexOf("\t") !== -1;
    p = writeAsciiTo(buf, p, preserve ? '><is><t xml:space="preserve">' : "><is><t>");
    this.pos = p;
    this.writeEscapedXstringUnchecked(value);
    this.pos = writeAsciiTo(this.buf, this.pos, "</t></is></c>");
  }

  writeBooleanCell(cellOpen: string, rowNumber: number, styleAttr: string, value: boolean) {
    this.ensure(cellOpen.length + styleAttr.length + 32);
    const buf = this.buf;
    let p = writeAsciiTo(buf, this.pos, cellOpen);
    p = writeUintTo(buf, p, rowNumber);
    buf[p++] = 34;
    if (styleAttr) p = writeAsciiTo(buf, p, styleAttr);
    p = writeAsciiTo(buf, p, value ? ' t="b"><v>1</v></c>' : ' t="b"><v>0</v></c>');
    this.pos = p;
  }

  writeFormulaNumberCell(
    cellOpen: string,
    rowNumber: number,
    styleAttr: string,
    formula: string,
    cached: number | null | undefined,
  ) {
    this.ensure(cellOpen.length + styleAttr.length + formula.length * 6 + 64);
    const buf = this.buf;
    let p = writeAsciiTo(buf, this.pos, cellOpen);
    p = writeUintTo(buf, p, rowNumber);
    buf[p++] = 34;
    if (styleAttr) p = writeAsciiTo(buf, p, styleAttr);
    p = writeAsciiTo(buf, p, "><f>");
    this.pos = p;
    this.writeEscapedXstringUnchecked(formula);
    p = this.pos;
    if (cached === null || cached === undefined) {
      p = writeAsciiTo(this.buf, p, "</f></c>");
    } else {
      p = writeAsciiTo(this.buf, p, "</f><v>");
      p = writeNumberTo(this.buf, p, cached);
      p = writeAsciiTo(this.buf, p, "</v></c>");
    }
    this.pos = p;
  }

  private writeEscapedXstringUnchecked(value: string) {
    const len = value.length;
    const buf = this.buf;
    let p = this.pos;
    for (let i = 0; i < len; i += 1) {
      const c = value.charCodeAt(i);
      if (c < 0x80) {
        if (c > 62 && c !== 95) {
          buf[p++] = c;
          continue;
        }
        if (c === 95) {
          if (
            i + 6 < len &&
            value.charCodeAt(i + 1) === 120 &&
            value.charCodeAt(i + 6) === 95 &&
            isHexCode(value.charCodeAt(i + 2)) &&
            isHexCode(value.charCodeAt(i + 3)) &&
            isHexCode(value.charCodeAt(i + 4)) &&
            isHexCode(value.charCodeAt(i + 5))
          ) {
            buf[p++] = 95;
            buf[p++] = 120;
            buf[p++] = 48;
            buf[p++] = 48;
            buf[p++] = 53;
            buf[p++] = 70;
            buf[p++] = 95;
          } else {
            buf[p++] = 95;
          }
          continue;
        }
        if (c === 38) {
          buf[p++] = 38;
          buf[p++] = 97;
          buf[p++] = 109;
          buf[p++] = 112;
          buf[p++] = 59;
          continue;
        }
        if (c === 60) {
          buf[p++] = 38;
          buf[p++] = 108;
          buf[p++] = 116;
          buf[p++] = 59;
          continue;
        }
        if (c === 62) {
          buf[p++] = 38;
          buf[p++] = 103;
          buf[p++] = 116;
          buf[p++] = 59;
          continue;
        }
        if (c === 34) {
          buf[p++] = 38;
          buf[p++] = 113;
          buf[p++] = 117;
          buf[p++] = 111;
          buf[p++] = 116;
          buf[p++] = 59;
          continue;
        }
        if (c === 39) {
          buf[p++] = 38;
          buf[p++] = 97;
          buf[p++] = 112;
          buf[p++] = 111;
          buf[p++] = 115;
          buf[p++] = 59;
          continue;
        }
        if (c >= 0x20 || c === 9 || c === 10 || c === 13) {
          buf[p++] = c;
        }
      } else if (c < 0x800) {
        buf[p++] = 0xc0 | (c >> 6);
        buf[p++] = 0x80 | (c & 0x3f);
      } else if (c >= 0xd800 && c <= 0xdbff) {
        if (i + 1 < len) {
          const next = value.charCodeAt(i + 1);
          if (next >= 0xdc00 && next <= 0xdfff) {
            i += 1;
            const cp = 0x10000 + ((c - 0xd800) << 10) + (next - 0xdc00);
            buf[p++] = 0xf0 | (cp >> 18);
            buf[p++] = 0x80 | ((cp >> 12) & 0x3f);
            buf[p++] = 0x80 | ((cp >> 6) & 0x3f);
            buf[p++] = 0x80 | (cp & 0x3f);
          }
        }
      } else if (c >= 0xdc00 && c <= 0xdfff) {
        // drop unpaired low surrogate
      } else if (c !== 0xfffe && c !== 0xffff) {
        buf[p++] = 0xe0 | (c >> 12);
        buf[p++] = 0x80 | ((c >> 6) & 0x3f);
        buf[p++] = 0x80 | (c & 0x3f);
      }
    }
    this.pos = p;
  }
}

function writeAsciiTo(buf: Uint8Array, pos: number, str: string): number {
  const len = str.length;
  for (let i = 0; i < len; i += 1) {
    buf[pos++] = str.charCodeAt(i);
  }
  return pos;
}

function writeUintTo(buf: Uint8Array, pos: number, n: number): number {
  if (n < 10) {
    buf[pos++] = 48 + n;
    return pos;
  }
  if (n < 100) {
    buf[pos++] = 48 + ((n / 10) | 0);
    buf[pos++] = 48 + (n % 10);
    return pos;
  }
  const start = pos;
  let v = n;
  while (v > 0) {
    buf[pos++] = 48 + (v % 10);
    v = Math.floor(v / 10);
  }
  for (let l = start, r = pos - 1; l < r; l += 1, r -= 1) {
    const tmp = buf[l]!;
    buf[l] = buf[r]!;
    buf[r] = tmp;
  }
  return pos;
}

function writeNumberTo(buf: Uint8Array, pos: number, n: number): number {
  if (Number.isInteger(n) && n >= 0 && n <= 0x7fffffff) {
    return writeUintTo(buf, pos, n);
  }
  return writeAsciiTo(buf, pos, String(n));
}

export interface CompiledColumn<T extends object> {
  readonly index: number;
  readonly id: string;
  readonly column: ResolvedColumn<T>;
  readonly colLetters: string;
  readonly cellOpen: string;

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

  lastStr: string | undefined;
  lastStrIdx: number;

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
  readonly rowStyleIndices: Int32Array;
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

    const colLetters = toColumnLetters(columnOffset + i);
    compiled[i] = {
      index: i,
      id: column.id,
      column,
      colLetters,
      cellOpen: `<c r="${colLetters}`,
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
      lastStr: undefined,
      lastStrIdx: -1,
      expr,
      singleRowFormula,
    };
  }

  const rowValues: CellData[] = new Array(colCount);
  const rowStyleIndices = new Int32Array(colCount);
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
    rowStyleIndices,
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
        col.lastStr = undefined;
        col.lastStrIdx = -1;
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

export function tryEvaluateSingleRow<T extends object>(
  compiled: CompiledTable<T>,
  row: T,
  logicalRowIndex: number,
  formulaRowIndex: number,
  ctx: SchemaContext | undefined,
  textOverflow: TextOverflowPolicy | undefined,
  storeFormulaValues: boolean,
  preparedColumns?: Array<unknown[] | undefined>,
): boolean {
  const cols = compiled.columns;
  const colCount = cols.length;
  const rowValues = compiled.rowValues;

  for (let i = 0; i < colCount; i += 1) {
    const col = cols[i]!;
    if (col.hasFormula) {
      rowValues[i] = null;
      continue;
    }
    const prepared = preparedColumns?.[i];
    const transformed = prepared
      ? prepared[logicalRowIndex]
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
 * Writes a single-row record (already evaluated into `compiled.rowValues[]`) directly into
 * `writer`'s UTF-8 byte buffer while updating column widths and numeric-text flags in the same pass.
 */
export function writeCompiledSingleRow<T extends object>(
  writer: XmlChunkWriter,
  out: { push(chunk: Uint8Array): void },
  compiled: CompiledTable<T>,
  row: T,
  logicalRowIndex: number,
  sheetRowNumber: number,
  ctx: SchemaContext | undefined,
  sharedStrings: SharedStringsCollector,
  bodyStyles: TableBodyStyles,
  textOverflow: TextOverflowPolicy | undefined,
  defaultRowHeight: number,
  widths: Float64Array,
  widthCapped: Uint8Array,
  numericTextFlags: Uint8Array,
  measureFormulas: boolean,
  fontOfStyle?: (styleIndex: number | undefined) => FontStyle | undefined,
  outline?: WorksheetRowOutline,
): void {
  const cols = compiled.columns;
  const colCount = cols.length;
  const rowValues = compiled.rowValues;
  const rowStyleIndices = compiled.rowStyleIndices;
  const rowValueFn = compiled.rowValueFn;

  let rowHeight = defaultRowHeight > DEFAULT_ROW_HEIGHT ? defaultRowHeight : DEFAULT_ROW_HEIGHT;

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

    if (col.isStaticStyle) {
      rowStyleIndices[i] = resolveStaticColumnStyleIndex(col, value, bodyStyles, rowValueFn);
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
      rowStyleIndices[i] = bodyStyles.resolve(i, { style: dynStyle, value, rowValue: rowValueFn });
      rowHeight = Math.max(rowHeight, estimateCellHeight(getCellPrimitiveValue(value), dynStyle));
    }
  }

  writer.writeRowOpen(sheetRowNumber, clampRowHeight(rowHeight), outline);

  for (let i = 0; i < colCount; i += 1) {
    const col = cols[i]!;
    const value = rowValues[i] ?? null;
    const styleIndex = rowStyleIndices[i]!;
    const styleAttr = compiled.styleAttrForIndex(styleIndex);

    if (value === null || value === undefined) {
      writer.writeEmptyCell(col.cellOpen, sheetRowNumber, styleAttr);
      continue;
    }

    const kind = typeof value;
    if (kind === "number") {
      if (!Number.isFinite(value as number)) {
        throw new Error(
          `Cell ${col.colLetters}${sheetRowNumber} has the number ${String(value)}. Excel cannot store it: map it to null or a finite number in the accessor.`,
        );
      }
      writer.writeNumberCell(col.cellOpen, sheetRowNumber, styleAttr, value as number);
      continue;
    }

    if (kind === "string" && (value as string).length <= 32_767) {
      const str = value as string;
      if (str === col.lastStr && col.lastStrIdx >= 0) {
        sharedStrings.bumpReference();
        writer.writeSharedStringCell(col.cellOpen, sheetRowNumber, styleAttr, col.lastStrIdx);
      } else {
        const idx = sharedStrings.add(str);
        if (idx < 0) {
          writer.writeInlineStringCell(col.cellOpen, sheetRowNumber, styleAttr, str);
        } else {
          col.lastStr = str;
          col.lastStrIdx = idx;
          writer.writeSharedStringCell(col.cellOpen, sheetRowNumber, styleAttr, idx);
        }
      }
      continue;
    }

    if (kind === "boolean") {
      writer.writeBooleanCell(col.cellOpen, sheetRowNumber, styleAttr, value as boolean);
      continue;
    }

    if (value instanceof Date) {
      const time = value.getTime();
      if (!Number.isNaN(time) && time >= EXCEL_MIN_DATE_MS && time <= EXCEL_MAX_DATE_MS) {
        writer.writeNumberCell(col.cellOpen, sheetRowNumber, styleAttr, toExcelSerial(value));
        continue;
      }
    } else if (isFormulaCell(value) && !value.error && value.formula.length <= 8_192) {
      const cached = value.value;
      if (
        cached === null ||
        cached === undefined ||
        (typeof cached === "number" && Number.isFinite(cached))
      ) {
        writer.writeFormulaNumberCell(
          col.cellOpen,
          sheetRowNumber,
          styleAttr,
          value.formula,
          cached,
        );
        continue;
      }
    }

    writer.writeUtf8(
      serializeCellAt(
        sheetRowNumber,
        col.colLetters,
        value,
        sharedStrings,
        styleAttr,
        styleIndex,
        textOverflow,
        fontOfStyle,
      ),
    );
  }

  writer.writeAscii("</row>");
  writer.maybeFlush(out);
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
