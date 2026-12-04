import type { PrimitiveCellValue } from "../schema/builder";
import type { CellStyle } from "../styles/types";
import type { ResolvedColumn } from "./rows";

const DEFAULT_ROW_HEIGHT = 30;
const DEFAULT_FONT_SIZE = 11;
const ROW_HEIGHT_PADDING = 2;

/**
 * Width, in characters, that a value takes once Excel displays it. A date is measured from the
 * number format it is shown with (`numFmt`), not from its ISO text: a `yyyy-mm-dd` date is 10
 * characters wide, not 24. `numFmt: null` means the format changes per row and isn't known
 * here, so the date keeps the wide ISO-text measure rather than risk `#####`.
 */
export function measurePrimitiveValue(value: PrimitiveCellValue, numFmt?: string | null) {
  if (value == null) return 0;
  if (typeof value === "string")
    return Math.max(...value.split("\n").map((part) => part.length), 0);
  if (typeof value === "number") return String(value).length;
  if (typeof value === "boolean") return value ? 4 : 5;
  if (value instanceof Date) return measureDate(value, numFmt);
  return 0;
}

const DATE_ONLY_WIDTH = 10;
const DATE_TIME_WIDTH = 16;

function measureDate(value: Date, numFmt: string | null | undefined) {
  if (Number.isNaN(value.getTime())) return 0;
  if (numFmt === null) return value.toISOString().length;
  if (numFmt) {
    const width = estimateNumberFormatWidth(numFmt);
    if (width > 0) return width;
  }
  const hasTime =
    value.getUTCHours() !== 0 || value.getUTCMinutes() !== 0 || value.getUTCSeconds() !== 0;
  return hasTime ? DATE_TIME_WIDTH : DATE_ONLY_WIDTH;
}

/**
 * Rough display width of a date/time number format: the first section, with literals kept,
 * escapes and `[...]` blocks dropped (except a currency symbol), and month/day names counted at
 * their longest English length.
 */
export function estimateNumberFormatWidth(numFmt: string) {
  const section = numFmt.split(";")[0] ?? "";
  let width = 0;
  let index = 0;
  while (index < section.length) {
    const char = section[index]!;
    if (char === '"') {
      const end = section.indexOf('"', index + 1);
      const literal = end === -1 ? section.slice(index + 1) : section.slice(index + 1, end);
      width += literal.length;
      index = end === -1 ? section.length : end + 1;
      continue;
    }
    if (char === "\\") {
      width += index + 1 < section.length ? 1 : 0;
      index += 2;
      continue;
    }
    if (char === "[") {
      const end = section.indexOf("]", index + 1);
      const block = end === -1 ? section.slice(index + 1) : section.slice(index + 1, end);
      if (block.startsWith("$")) width += (block.slice(1).split("-")[0] ?? "").length;
      // Elapsed time ([h], [mm], [ss]) shows at least that many digits, usually more.
      else if (/^(h+|m+|s+)$/i.test(block)) width += block.length + 2;
      index = end === -1 ? section.length : end + 1;
      continue;
    }
    if (char === "_" || char === "*") {
      width += char === "_" ? 1 : 0;
      index += 2;
      continue;
    }
    const rest = section.slice(index);
    const lower = rest.toLowerCase();
    if (lower.startsWith("am/pm")) {
      width += 2;
      index += 5;
      continue;
    }
    if (lower.startsWith("mmmmm")) {
      width += 1;
      index += 5;
      continue;
    }
    if (lower.startsWith("mmmm") || lower.startsWith("dddd")) {
      width += 9;
      index += 4;
      continue;
    }
    if (lower.startsWith("mmm") || lower.startsWith("ddd")) {
      width += 3;
      index += 3;
      continue;
    }
    // A lone d, m, h or s shows one or two digits: count two.
    const lowerChar = char.toLowerCase();
    if (
      /[dmhs]/.test(lowerChar) &&
      section[index - 1]?.toLowerCase() !== lowerChar &&
      section[index + 1]?.toLowerCase() !== lowerChar
    ) {
      width += 2;
      index += 1;
      continue;
    }
    width += 1;
    index += 1;
  }
  return width;
}

/**
 * The number format a column's cells are written with, for measuring dates: the format string,
 * `undefined` when the column has none, or `null` when it is computed per row (`format` or
 * `style` is a function) and can't be known up front.
 */
export function staticColumnNumFmt(column: {
  format?: unknown;
  style?: unknown;
}): string | null | undefined {
  if (typeof column.format === "function") return null;
  if (typeof column.format === "string") return column.format;
  if (typeof column.style === "function") return null;
  if (typeof column.style === "object" && column.style !== null) {
    const numFmt = (column.style as { numFmt?: unknown }).numFmt;
    return typeof numFmt === "string" ? numFmt : undefined;
  }
  return undefined;
}

export function resolveColumnWidth<T extends object>(params: {
  column: ResolvedColumn<T>;
  currentWidth: number;
  measuredWidth: number;
}) {
  if (typeof params.column.width === "number") {
    return params.column.width;
  }

  const shouldAutoSize = params.column.autoWidth ?? true;
  const nextWidth = shouldAutoSize
    ? Math.max(params.currentWidth, params.measuredWidth)
    : params.currentWidth;
  const maxBoundWidth =
    typeof params.column.maxWidth === "number"
      ? Math.min(nextWidth, params.column.maxWidth)
      : nextWidth;

  return typeof params.column.minWidth === "number"
    ? Math.max(maxBoundWidth, params.column.minWidth)
    : maxBoundWidth;
}

export function estimateRowHeight(
  values: PrimitiveCellValue[],
  styles: Array<CellStyle | undefined>,
) {
  let height = DEFAULT_ROW_HEIGHT;

  values.forEach((value, index) => {
    const style = styles[index];
    const fontSize = style?.font?.size ?? DEFAULT_FONT_SIZE;
    const lineCount = typeof value === "string" && value.length > 0 ? value.split("\n").length : 1;
    const lineHeight = Math.max(
      DEFAULT_ROW_HEIGHT,
      Math.ceil(fontSize * 1.33) + ROW_HEIGHT_PADDING,
    );
    height = Math.max(height, lineCount * lineHeight);
  });

  return height;
}

export function getDefaultRowHeight() {
  return DEFAULT_ROW_HEIGHT;
}

/** Excel's tallest row, in points. A taller `ht` is an error when the file opens. */
export const MAX_ROW_HEIGHT = 409;

/** A row height Excel accepts: at most 409 points. */
export function clampRowHeight(height: number) {
  return Math.min(height, MAX_ROW_HEIGHT);
}
