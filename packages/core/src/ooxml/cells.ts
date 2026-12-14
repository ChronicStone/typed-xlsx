import { toExcelSerial } from "../excel-date";
import { formulaText, textElement, xmlEscape, xmlSelfClosing, xstring } from "./xml";
import type { PrimitiveCellValue } from "../schema/builder";
import type { SharedStringsCollector } from "./shared-strings";
import { clipCellText, fitCellText, type TextOverflowPolicy } from "../workbook/internal/limits";
import { bigintCellValue, isFormulaCell, type CellData, type FormulaErrorCode } from "../cell-data";
import { isRichText, richText, type RichText } from "../rich-text";
import type { FontStyle } from "../styles/types";
import { colorHex, toArgbColor } from "../styles/color";

const EXCEL_MIN_DATE_MS = Date.UTC(1900, 0, 1);
const EXCEL_MAX_DATE_MS = Date.UTC(9999, 11, 31, 23, 59, 59, 999);

function toExcelSerialDate(ref: string, value: Date) {
  const time = value.getTime();
  if (Number.isNaN(time)) {
    throw new Error(
      `Cell ${ref} has an invalid Date. Return a valid Date or null from the accessor.`,
    );
  }
  if (time < EXCEL_MIN_DATE_MS || time > EXCEL_MAX_DATE_MS) {
    throw new Error(
      `Cell ${ref} has the date ${value.toISOString()}, which is outside Excel's range (1900-01-01 to 9999-12-31). Return a date in that range, a string or null from the accessor.`,
    );
  }
  return toExcelSerial(value);
}

/**
 * Maps a raw accessor result to a value Excel can store. Throws for values that would otherwise
 * produce an invalid file or silently become an empty cell.
 */
function toWritableValue(
  ref: string,
  value: unknown,
  textOverflow?: TextOverflowPolicy,
): string | number | boolean | Date | null {
  if (value === null || value === undefined) return null;
  switch (typeof value) {
    case "string":
      return fitCellText(ref, value, textOverflow);
    case "boolean":
      return value;
    case "number":
      if (!Number.isFinite(value)) {
        throw new Error(
          `Cell ${ref} has the number ${String(value)}. Excel cannot store it: map it to null or a finite number in the accessor.`,
        );
      }
      return value;
    case "bigint":
      return bigintCellValue(value);
    case "object":
      if (value instanceof Date) return value;
      break;
    default:
      break;
  }
  throw new Error(
    `Cell ${ref} got a ${typeof value} value. Return a string, number, boolean, Date or null from the accessor (for a Decimal, call .toNumber() or .toString()).`,
  );
}

const columnLetters: string[] = [];

export function toColumnLetters(column: number) {
  const cached = columnLetters[column];
  if (cached !== undefined) return cached;
  let result = "";
  let current = column;

  do {
    result = String.fromCharCode(65 + (current % 26)) + result;
    current = Math.floor(current / 26) - 1;
  } while (current >= 0);

  if (column >= 0 && column < 16_384) columnLetters[column] = result;
  return result;
}

export function toCellRef(row: number, column: number) {
  return `${toColumnLetters(column)}${row + 1}`;
}

const BLOCKED_HYPERLINK_SCHEME = /^(javascript|vbscript|data):/i;

/** Rejects hyperlink targets that run script when clicked. Other schemes are left alone. */
export function assertSafeHyperlinkTarget(target: string, columnId: string) {
  // Browsers ignore whitespace and control characters inside a scheme ("java\tscript:").
  // eslint-disable-next-line no-control-regex
  const normalized = target.replace(/[\u0000-\u0020\u007F]+/g, "");
  const match = BLOCKED_HYPERLINK_SCHEME.exec(normalized);
  if (match) {
    throw new Error(
      `Column '${columnId}' has a hyperlink with the '${match[1]!.toLowerCase()}:' scheme, which is not allowed. Use an http(s), mailto, file, relative or '#Sheet!A1' target.`,
    );
  }
}

export function serializeCell(
  row: number,
  column: number,
  value: CellData,
  sharedStrings: SharedStringsCollector,
  styleIndex?: number,
  _hyperlink?: import("../planner/rows").PlannedHyperlink,
  textOverflow?: TextOverflowPolicy,
  fontOfStyle?: (styleIndex: number | undefined) => FontStyle | undefined,
) {
  return serializeCellAt(
    row + 1,
    toColumnLetters(column),
    value,
    sharedStrings,
    styleIndex && styleIndex > 0 ? ` s="${styleIndex}"` : "",
    styleIndex,
    textOverflow,
    fontOfStyle,
  );
}

/** Hot-path cell serializer with pre-computed 1-based row number, column letters and style attribute. */
export function serializeCellAt(
  rowNumber: number,
  colLetters: string,
  value: CellData,
  sharedStrings: SharedStringsCollector,
  styleAttr: string,
  styleIndex?: number,
  textOverflow?: TextOverflowPolicy,
  fontOfStyle?: (styleIndex: number | undefined) => FontStyle | undefined,
) {
  if (value === null || value === undefined) {
    return `<c r="${colLetters}${rowNumber}"${styleAttr}/>`;
  }

  const kind = typeof value;
  if (kind === "number") {
    if (!Number.isFinite(value as number)) {
      throw new Error(
        `Cell ${colLetters}${rowNumber} has the number ${String(value)}. Excel cannot store it: map it to null or a finite number in the accessor.`,
      );
    }
    return `<c r="${colLetters}${rowNumber}"${styleAttr}><v>${value}</v></c>`;
  }

  if (kind === "string") {
    const str =
      (value as string).length > 32_767
        ? fitCellText(`${colLetters}${rowNumber}`, value as string, textOverflow)
        : (value as string);
    const index = sharedStrings.add(str);
    if (index < 0) {
      return `<c r="${colLetters}${rowNumber}" t="inlineStr"${styleAttr}><is>${textElement(str)}</is></c>`;
    }
    return `<c r="${colLetters}${rowNumber}"${styleAttr} t="s"><v>${index}</v></c>`;
  }

  if (kind === "boolean") {
    return `<c r="${colLetters}${rowNumber}"${styleAttr} t="b"><v>${value ? "1" : "0"}</v></c>`;
  }

  const ref = `${colLetters}${rowNumber}`;
  if (value instanceof Date) {
    return `<c r="${ref}"${styleAttr}><v>${toExcelSerialDate(ref, value)}</v></c>`;
  }

  if (isRichText(value)) {
    return `<c r="${ref}" t="inlineStr"${styleAttr}><is>${writeRichTextRuns(fitRichText(ref, value, textOverflow), fontOfStyle?.(styleIndex))}</is></c>`;
  }

  if (isFormulaCell(value)) {
    return serializeFormulaCell(
      `<c r="${ref}"${styleAttr}`,
      ref,
      value.formula,
      value.value,
      textOverflow,
      value.error,
    );
  }

  const writable = toWritableValue(ref, value, textOverflow);
  if (writable === null) {
    return `<c r="${ref}"${styleAttr}/>`;
  }
  if (typeof writable === "string") {
    const index = sharedStrings.add(writable);
    if (index < 0)
      return `<c r="${ref}" t="inlineStr"${styleAttr}><is>${textElement(writable)}</is></c>`;
    return `<c r="${ref}"${styleAttr} t="s"><v>${index}</v></c>`;
  }
  if (typeof writable === "number") {
    return `<c r="${ref}"${styleAttr}><v>${writable}</v></c>`;
  }
  if (typeof writable === "boolean") {
    return `<c r="${ref}"${styleAttr} t="b"><v>${writable ? "1" : "0"}</v></c>`;
  }
  return `<c r="${ref}"${styleAttr}><v>${toExcelSerialDate(ref, writable)}</v></c>`;
}

/** `opening` is `<c r=".." s=".."` without its end; the cached value's type follows it. */
function serializeFormulaCell(
  opening: string,
  ref: string,
  formula: string,
  rawValue?: PrimitiveCellValue,
  textOverflow?: TextOverflowPolicy,
  error?: FormulaErrorCode,
) {
  const f = `<f>${formulaText(formula)}</f>`;
  // A formula error is stored as its code, e.g. `#DIV/0!`, with t="e".
  if (error) return `${opening} t="e">${f}<v>${xmlEscape(error)}</v></c>`;

  const value = toWritableValue(ref, rawValue, textOverflow);
  if (value === null) return `${opening}>${f}</c>`;
  if (typeof value === "string") {
    return `${opening} t="str">${f}<v>${xmlEscape(xstring(value))}</v></c>`;
  }
  if (typeof value === "boolean") return `${opening} t="b">${f}<v>${value ? "1" : "0"}</v></c>`;
  if (value instanceof Date) return `${opening}>${f}<v>${toExcelSerialDate(ref, value)}</v></c>`;
  return `${opening}>${f}<v>${value}</v></c>`;
}

export function serializeInlineStringCell(
  row: number,
  column: number,
  value: string,
  styleIndex?: number,
  _hyperlink?: import("../planner/rows").PlannedHyperlink,
  textOverflow?: TextOverflowPolicy,
) {
  const ref = toCellRef(row, column);

  const style = styleIndex && styleIndex > 0 ? ` s="${styleIndex}"` : "";
  const text = fitCellText(ref, value, textOverflow);
  return `<c r="${ref}" t="inlineStr"${style}><is>${textElement(text)}</is></c>`;
}

/**
 * A cell of rich text. It is always written inline (`<is>`), in buffered and streamed workbooks
 * alike, so shared strings only ever hold plain text.
 */
export function serializeRichTextCell(
  row: number,
  column: number,
  value: RichText,
  styleIndex?: number,
  textOverflow?: TextOverflowPolicy,
  cellFont?: FontStyle,
) {
  const ref = toCellRef(row, column);
  const style = styleIndex && styleIndex > 0 ? ` s="${styleIndex}"` : "";
  return `<c r="${ref}" t="inlineStr"${style}><is>${writeRichTextRuns(fitRichText(ref, value, textOverflow), cellFont)}</is></c>`;
}

/**
 * Runs of rich text, as `<r>` elements for `<is>` or `<si>`. A run's properties replace the cell's
 * font rather than adding to it, so each run carries the cell's font with its own options on top.
 */
export function writeRichTextRuns(value: RichText, cellFont?: FontStyle) {
  return value.runs
    .map((run) => {
      const font = cellFont ? { ...cellFont, ...run.font } : run.font;
      return `<r>${writeRunProperties(font)}${textElement(run.text)}</r>`;
    })
    .join("");
}

// Run properties follow the schema's order: rFont, b, i, strike, color, sz, u.
function writeRunProperties(font: FontStyle | undefined) {
  if (!font) return "";
  const properties = [
    font.name ? xmlSelfClosing("rFont", { val: font.name }) : "",
    font.bold ? "<b/>" : "",
    font.italic ? "<i/>" : "",
    font.strike ? "<strike/>" : "",
    colorHex(font.color)
      ? xmlSelfClosing("color", { rgb: toArgbColor(colorHex(font.color)!) })
      : "",
    font.size !== undefined ? xmlSelfClosing("sz", { val: font.size }) : "",
    font.underline ? "<u/>" : "",
  ].join("");
  return properties ? `<rPr>${properties}</rPr>` : "";
}

/** Rich text a cell can hold: within the limit as is; longer, it throws or is cut, per policy. */
export function fitRichText(ref: string, value: RichText, textOverflow?: TextOverflowPolicy) {
  if (value.text === fitCellText(ref, value.text, textOverflow)) return value;
  return clipRichText(value);
}

/** Cuts rich text to Excel's cell limit, ending with an ellipsis, keeping each run's font. */
export function clipRichText(value: RichText): RichText {
  const clipped = clipCellText(value.text);
  if (clipped === value.text) return value;
  const keep = clipped.length - 1;
  const runs: Array<{ text: string; font?: FontStyle }> = [];
  let length = 0;
  for (const run of value.runs) {
    if (length >= keep) break;
    const text = run.text.slice(0, keep - length);
    runs.push({ text, font: run.font });
    length += text.length;
  }
  const last = runs.at(-1);
  if (last) last.text = clipped.slice(length - last.text.length);
  return richText(runs);
}
