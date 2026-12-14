import type { PrimitiveCellValue } from "../schema/builder";
import type { CellStyle } from "../styles/types";
import type { ResolvedColumn } from "./rows";

const DEFAULT_ROW_HEIGHT = 30;
const DEFAULT_FONT_SIZE = 11;
const ROW_HEIGHT_PADDING = 2;

/**
 * Width, in characters, that a value takes once Excel displays it. Dates and numbers are measured
 * from the number format they are shown with (`numFmt`): a `yyyy-mm-dd` date is 10 characters
 * wide, not 24, and `123456789` shown as `#,##0.00 "EUR"` is 18, not 9. `numFmt: null` means the
 * format changes per row and isn't known here, so a date keeps the wide ISO-text measure rather
 * than risk `#####`, and a number its plain text. East Asian wide characters count twice.
 */
export function measurePrimitiveValue(value: PrimitiveCellValue | bigint, numFmt?: string | null) {
  if (value == null) return 0;
  if (typeof value === "string") return measureText(value);
  if (typeof value === "number") return measureNumber(value, numFmt);
  if (typeof value === "boolean") return value ? 4 : 5;
  if (value instanceof Date) return measureDate(value, numFmt);
  if (typeof value === "bigint") {
    // A bigint Excel can hold exactly is written as a number; a larger one is written as text.
    const asNumber = Number(value);
    return Number.isSafeInteger(asNumber) ? measureNumber(asNumber, numFmt) : String(value).length;
  }
  return 0;
}

/** Characters that may be East Asian Wide/Fullwidth or a surrogate pair (emoji / CJK ext). */
const MAYBE_WIDE = /[\u1100-\u115f\u2e80-\udfff\uf900-\uffff]/;

/** Number of newline-separated lines in `value` (at least 1). */
export function countLines(value: string) {
  let pos = value.indexOf("\n");
  if (pos === -1) return 1;
  let lines = 2;
  while ((pos = value.indexOf("\n", pos + 1)) !== -1) lines += 1;
  return lines;
}

/** Display width of text: its widest line, with East Asian wide characters counted twice. */
export function measureText(value: string) {
  const firstNewline = value.indexOf("\n");
  if (firstNewline === -1) {
    return MAYBE_WIDE.test(value) ? measureWideText(value, 0, value.length) : value.length;
  }
  const hasMaybeWide = MAYBE_WIDE.test(value);
  let widest = 0;
  let start = 0;
  let end = firstNewline;
  for (;;) {
    const width = hasMaybeWide ? measureWideText(value, start, end) : end - start;
    if (width > widest) widest = width;
    if (end === value.length) break;
    start = end + 1;
    const next = value.indexOf("\n", start);
    end = next === -1 ? value.length : next;
  }
  return widest;
}

function measureWideText(line: string, start: number, end: number) {
  let width = 0;
  for (let i = start; i < end; i += 1) {
    const code = line.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < end) {
      const low = line.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        const cp = ((code - 0xd800) << 10) + (low - 0xdc00) + 0x10000;
        width += isWideCodePoint(cp) ? 2 : 1;
        i += 1;
        continue;
      }
    }
    width += code >= 0x1100 && isWideCodePoint(code) ? 2 : 1;
  }
  return width;
}

/** East Asian Wide and Fullwidth ranges (Unicode UAX #11), plus the common emoji blocks. */
function isWideCodePoint(code: number) {
  return (
    (code >= 0x1100 && code <= 0x115f) ||
    (code >= 0x2e80 && code <= 0x303e) ||
    (code >= 0x3041 && code <= 0x33ff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0xa000 && code <= 0xa4cf) ||
    (code >= 0xa960 && code <= 0xa97f) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe10 && code <= 0xfe19) ||
    (code >= 0xfe30 && code <= 0xfe6f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    (code >= 0x1f300 && code <= 0x1f64f) ||
    (code >= 0x1f900 && code <= 0x1f9ff) ||
    (code >= 0x20000 && code <= 0x3fffd)
  );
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

const POW10 = [1, 1e1, 1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12, 1e13, 1e14, 1e15];

function fastIntegerDigits(scaled: number, decimals: number) {
  if (scaled < 1e15) {
    let digits = 0;
    while (scaled >= POW10[digits]!) digits++;
    if (POW10[digits]! - scaled > 0.5) return digits;
  }
  if (scaled < 1e21) {
    const fixed = scaled.toFixed(Math.min(decimals, 100));
    const dot = fixed.indexOf(".");
    const intLen = dot === -1 ? fixed.length : dot;
    return intLen === 1 && fixed.charCodeAt(0) === 48 ? 0 : intLen;
  }
  return Math.floor(Math.log10(scaled)) + 1;
}

export function measureNumberWithFormat(value: number, format: ParsedNumberFormat) {
  if (!Number.isFinite(value)) return String(value).length;
  if (format.hasConditional) {
    let widest = 0;
    for (let i = 0; i < format.sections.length; i += 1) {
      const w = measureSection(format.sections[i]!, value, true);
      if (w > widest) widest = w;
    }
    return widest;
  }
  const positive = format.sections[0];
  if (!positive) return String(value).length;
  const negative = format.sections[1];
  const zero = format.sections[2];
  if (value < 0 && negative) return measureSection(negative, value, false);
  if (value === 0 && zero) return measureSection(zero, value, false);
  return measureSection(positive, value, true) + (value < 0 && !negative ? 1 : 0);
}

function measureNumber(value: number, numFmt: string | null | undefined) {
  if (!numFmt || !Number.isFinite(value)) return String(value).length;
  return measureNumberWithFormat(value, parseNumberFormat(numFmt));
}

function measureSection(section: NumberFormatSection, value: number, signed: boolean) {
  if (section.dateWidth > 0) return section.dateWidth;
  if (section.general || (section.text && section.placeholders === 0)) {
    return section.literalWidth + String(signed ? value : Math.abs(value)).length;
  }
  if (section.placeholders === 0) return section.literalWidth;

  let scaled = Math.abs(value);
  if (section.percent > 0) scaled *= 100 ** section.percent;
  if (section.scale > 0) scaled /= 1000 ** section.scale;

  let width = section.literalWidth + section.percent;
  if (section.exponent) {
    // 1.23E+05: the integer placeholders, the decimals, then "E+" and the exponent digits.
    const exponentDigits = Math.max(
      section.exponentDigits,
      scaled === 0 ? 1 : String(Math.abs(Math.floor(Math.log10(scaled)))).length,
    );
    return (
      width +
      Math.max(section.integerDigits, 1) +
      (section.decimalPoint ? 1 + section.decimals : 0) +
      2 +
      exponentDigits
    );
  }

  let integerDigits = fastIntegerDigits(scaled, section.decimals);
  if (section.integerDigits > integerDigits) integerDigits = section.integerDigits;
  if (section.thousands && integerDigits > 3) integerDigits += Math.floor((integerDigits - 1) / 3);
  width += integerDigits;
  if (section.decimalPoint) width += 1 + section.decimals;
  return width;
}

type NumberFormatSection = {
  /** Width of everything shown as is: quoted text, escapes, currency symbols, `_x` spaces. */
  literalWidth: number;
  /** Count of `0`, `#` and `?` placeholders, in any part. */
  placeholders: number;
  /** `0` and `?` placeholders before the decimal point: digits always shown. */
  integerDigits: number;
  decimalPoint: boolean;
  /** Placeholders after the decimal point. */
  decimals: number;
  /** A `,` between integer placeholders: thousands are grouped. */
  thousands: boolean;
  /** Trailing `,` after the placeholders: each one divides by 1000. */
  scale: number;
  /** Each `%` multiplies by 100. */
  percent: number;
  exponent: boolean;
  exponentDigits: number;
  general: boolean;
  text: boolean;
  /** `[>100]`-style condition: the section applies to some values only. */
  conditional: boolean;
  /** Width of a date/time section, 0 when the section holds no date or time token. */
  dateWidth: number;
};

export type ParsedNumberFormat = {
  sections: NumberFormatSection[];
  hasConditional: boolean;
};

const parsedFormats = new Map<string, ParsedNumberFormat>();
const dateFormatWidths = new Map<string, number>();
const FORMAT_CACHE_LIMIT = 512;

/** Format strings are parsed once and reused: measuring runs for every cell. */
function remember<V>(cache: Map<string, V>, key: string, value: V) {
  if (cache.size >= FORMAT_CACHE_LIMIT) cache.clear();
  cache.set(key, value);
  return value;
}

export function parseNumberFormat(numFmt: string): ParsedNumberFormat {
  const cached = parsedFormats.get(numFmt);
  if (cached) return cached;
  const sections = splitFormatSections(numFmt).map(parseNumberFormatSection);
  return remember(parsedFormats, numFmt, {
    sections,
    hasConditional: sections.some((section) => section.conditional),
  });
}

/** Splits a format on `;`, leaving `;` inside quotes, escapes and `[...]` alone. */
function splitFormatSections(numFmt: string) {
  const sections: string[] = [];
  let start = 0;
  let index = 0;
  while (index < numFmt.length) {
    const char = numFmt[index]!;
    if (char === '"') {
      const end = numFmt.indexOf('"', index + 1);
      index = end === -1 ? numFmt.length : end + 1;
    } else if (char === "[") {
      const end = numFmt.indexOf("]", index + 1);
      index = end === -1 ? numFmt.length : end + 1;
    } else if (char === "\\" || char === "_" || char === "*") {
      index += 2;
    } else if (char === ";") {
      sections.push(numFmt.slice(start, index));
      start = index + 1;
      index += 1;
    } else {
      index += 1;
    }
  }
  sections.push(numFmt.slice(start));
  return sections;
}

const DATE_TOKEN = /[ymdhs]/i;
const DIGIT_PLACEHOLDER = /[0#?]/;

function parseNumberFormatSection(section: string): NumberFormatSection {
  const parsed: NumberFormatSection = {
    literalWidth: 0,
    placeholders: 0,
    integerDigits: 0,
    decimalPoint: false,
    decimals: 0,
    thousands: false,
    scale: 0,
    percent: 0,
    exponent: false,
    exponentDigits: 0,
    general: false,
    text: false,
    conditional: false,
    dateWidth: 0,
  };
  let hasDate = false;
  let index = 0;
  while (index < section.length) {
    const char = section[index]!;
    if (char === '"') {
      const end = section.indexOf('"', index + 1);
      parsed.literalWidth += measureText(
        end === -1 ? section.slice(index + 1) : section.slice(index + 1, end),
      );
      index = end === -1 ? section.length : end + 1;
      continue;
    }
    if (char === "\\") {
      if (index + 1 < section.length) parsed.literalWidth += measureText(section[index + 1]!);
      index += 2;
      continue;
    }
    if (char === "[") {
      const end = section.indexOf("]", index + 1);
      const block = end === -1 ? section.slice(index + 1) : section.slice(index + 1, end);
      if (block.startsWith("$")) parsed.literalWidth += measureText(block.slice(1).split("-")[0]!);
      else if (/^(h+|m+|s+)$/i.test(block)) hasDate = true;
      else if (/^[<>=]/.test(block)) parsed.conditional = true;
      index = end === -1 ? section.length : end + 1;
      continue;
    }
    if (char === "_" || char === "*") {
      parsed.literalWidth += char === "_" ? 1 : 0;
      index += 2;
      continue;
    }
    if (section.slice(index, index + 7).toLowerCase() === "general") {
      parsed.general = true;
      index += 7;
      continue;
    }
    if (DIGIT_PLACEHOLDER.test(char)) {
      parsed.placeholders += 1;
      if (parsed.exponent) parsed.exponentDigits += 1;
      else if (parsed.decimalPoint) parsed.decimals += 1;
      else if (char !== "#") parsed.integerDigits += 1;
      index += 1;
      continue;
    }
    if (char === "." && !parsed.decimalPoint && !parsed.exponent && !hasDate) {
      parsed.decimalPoint = true;
      index += 1;
      continue;
    }
    if (char === ",") {
      const afterPlaceholder = DIGIT_PLACEHOLDER.test(section[index - 1] ?? "") || parsed.scale > 0;
      if (afterPlaceholder && DIGIT_PLACEHOLDER.test(section[index + 1] ?? "")) {
        parsed.thousands = !parsed.decimalPoint || parsed.thousands;
        parsed.scale = 0;
      } else if (afterPlaceholder) {
        parsed.scale += 1;
      } else {
        parsed.literalWidth += 1;
      }
      index += 1;
      continue;
    }
    if (char === "%") {
      parsed.percent += 1;
      index += 1;
      continue;
    }
    if (
      (char === "E" || char === "e") &&
      (section[index + 1] === "+" || section[index + 1] === "-") &&
      parsed.placeholders > 0
    ) {
      parsed.exponent = true;
      index += 2;
      continue;
    }
    if (char === "@") {
      parsed.text = true;
      index += 1;
      continue;
    }
    if (DATE_TOKEN.test(char) || section.slice(index, index + 5).toLowerCase() === "am/pm") {
      hasDate = true;
      index += 1;
      continue;
    }
    parsed.literalWidth += measureText(char);
    index += 1;
  }
  if (hasDate) parsed.dateWidth = estimateDateSectionWidth(section);
  return parsed;
}

/**
 * Rough display width of a date/time number format: the first section, with literals kept,
 * escapes and `[...]` blocks dropped (except a currency symbol), and month/day names counted at
 * their longest English length.
 */
export function estimateNumberFormatWidth(numFmt: string) {
  const cached = dateFormatWidths.get(numFmt);
  if (cached !== undefined) return cached;
  return remember(
    dateFormatWidths,
    numFmt,
    estimateDateSectionWidth(splitFormatSections(numFmt)[0] ?? ""),
  );
}

function estimateDateSectionWidth(section: string) {
  let width = 0;
  let index = 0;
  while (index < section.length) {
    const char = section[index]!;
    if (char === '"') {
      const end = section.indexOf('"', index + 1);
      const literal = end === -1 ? section.slice(index + 1) : section.slice(index + 1, end);
      width += measureText(literal);
      index = end === -1 ? section.length : end + 1;
      continue;
    }
    if (char === "\\") {
      width += index + 1 < section.length ? measureText(section[index + 1]!) : 0;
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

export function estimateCellHeight(value: PrimitiveCellValue, style: CellStyle | undefined) {
  const fontSize = style?.font?.size;
  const lines = typeof value === "string" ? countLines(value) : 1;
  if (lines === 1 && (fontSize === undefined || fontSize <= 21)) return DEFAULT_ROW_HEIGHT;
  return (
    lines *
    Math.max(
      DEFAULT_ROW_HEIGHT,
      Math.ceil((fontSize ?? DEFAULT_FONT_SIZE) * 1.33) + ROW_HEIGHT_PADDING,
    )
  );
}

export function estimateRowHeight(
  values: PrimitiveCellValue[],
  styles: Array<CellStyle | undefined>,
) {
  let height = DEFAULT_ROW_HEIGHT;

  for (let index = 0; index < values.length; index += 1) {
    const cellHeight = estimateCellHeight(values[index] ?? null, styles[index]);
    if (cellHeight > height) height = cellHeight;
  }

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
