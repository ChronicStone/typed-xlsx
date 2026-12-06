import { FormulaError, getCellPrimitiveValue, isFormulaCell, type CellData } from "../cell-data";
import { toExcelSerial } from "../excel-date";
import type { PrimitiveCellValue } from "../schema/builder";
import { createFormulaRangeStats, stepFormulaRangeStats, type FormulaRangeStats } from "./evaluate";

/**
 * What the stored value of a cross-table formula reads from a bound table, folded as the rows go
 * by: a column's range statistics, a lookup index, or the per-key totals of a criteria function.
 * Each is registered before the rows are fed, so a streamed table keeps only these, never its rows.
 */

/** A result the evaluator can't be sure Excel computes the same way. */
export const UNKNOWN_RESULT = Symbol("unknown-result");
export type TableResult = PrimitiveCellValue | FormulaError | typeof UNKNOWN_RESULT;

const NA = new FormulaError("#N/A");
const DIV_0 = new FormulaError("#DIV/0!");

/** Wildcards MATCH, COUNTIF and SUMIF read in text: the match is not a plain equality. */
const WILDCARD = /[*?~]/;
// oxlint-disable-next-line no-control-regex
const ASCII = /^[\x00-\x7F]*$/;

/**
 * A fold wide enough to put together every pair of texts Excel might call equal: case (including
 * `ß`/`SS` and Turkish `İ`/`ı`), accents and character width. Two texts that differ under it are
 * different in Excel; two texts it puts together may or may not be.
 */
function looseFold(text: string) {
  return text.normalize("NFKD").replace(/\p{M}/gu, "").toUpperCase().toLowerCase();
}

/** Value of a cell as MATCH and COUNTIF see it; `undefined` for a cell that matches nothing. */
type CellKey =
  | { type: "number"; value: number }
  | { type: "text"; value: string }
  | { type: "boolean"; value: boolean };

function cellKeyOf(value: PrimitiveCellValue): CellKey | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  if (typeof value === "number")
    return Number.isFinite(value) ? { type: "number", value } : undefined;
  if (value instanceof Date) return { type: "number", value: toExcelSerial(value) };
  if (typeof value === "boolean") return { type: "boolean", value };
  return { type: "text", value };
}

/**
 * The group a key falls in: numbers that are equal at Excel's 15 significant digits, texts equal
 * under `looseFold`. Keys of one group may be equal in Excel; keys of different groups never are.
 */
function groupOf(key: CellKey) {
  if (key.type === "number") return `n:${Number(key.value.toPrecision(15))}`;
  if (key.type === "boolean") return `b:${key.value}`;
  return `s:${looseFold(key.value)}`;
}

function exactOf(key: CellKey) {
  return key.type === "text" ? `s:${key.value}` : `${key.type[0]}:${key.value}`;
}

/** A cell read for a key. `unknown` when it is a formula with no stored value. */
function readCell(cell: CellData): PrimitiveCellValue | FormulaError | typeof UNKNOWN_RESULT {
  if (isFormulaCell(cell)) {
    if (cell.error) return new FormulaError(cell.error);
    return cell.value === undefined || cell.value === null ? UNKNOWN_RESULT : cell.value;
  }
  return getCellPrimitiveValue(cell);
}

interface Variant<TData> {
  /** Exact key, as written. */
  key: CellKey;
  firstRow: number;
  data: TData;
}

/**
 * The variants of the group a key falls in that Excel matches with `key`, or `undefined` when that
 * is not certain. Excel compares text ignoring case; only ASCII case is certain to fold the same
 * way here, so non-ASCII text is matched only when it is the one variant of its group and the very
 * same text.
 */
function matchingVariants<TData>(
  variants: readonly Variant<TData>[] | undefined,
  key: CellKey,
): readonly Variant<TData>[] | undefined {
  if (!variants) return [];
  if (key.type === "text") {
    if (variants.every((variant) => variant.key.type === "text" && ASCII.test(variant.key.value))) {
      if (!ASCII.test(key.value)) return undefined;
      return variants;
    }
    if (
      variants.length === 1 &&
      variants[0]!.key.type === "text" &&
      variants[0]!.key.value === key.value
    ) {
      return variants;
    }
    return undefined;
  }
  if (key.type === "number") {
    if (variants.length === 1 && variants[0]!.key.value === key.value) return variants;
    return undefined;
  }
  return variants.filter((variant) => variant.key.value === key.value);
}

function addVariant<TData>(
  groups: Map<string, Variant<TData>[]>,
  key: CellKey,
  row: number,
  create: () => TData,
): Variant<TData> {
  const group = groupOf(key);
  let variants = groups.get(group);
  if (!variants) {
    variants = [];
    groups.set(group, variants);
  }
  const exact = exactOf(key);
  let variant = variants.find((candidate) => exactOf(candidate.key) === exact);
  if (!variant) {
    variant = { key, firstRow: row, data: create() };
    variants.push(variant);
  }
  return variant;
}

/** `INDEX(take, MATCH(is, where, 0))` over the rows fed so far: the first row of each key. */
export class LookupIndex {
  private readonly groups = new Map<string, Variant<CellData>[]>();
  private unknown = false;
  private row = 0;

  feed(where: CellData, take: CellData) {
    const row = this.row++;
    if (this.unknown) return;
    const value = readCell(where);
    if (value === UNKNOWN_RESULT) {
      this.unknown = true;
      return;
    }
    if (value instanceof FormulaError) return;
    const key = cellKeyOf(value);
    if (!key) return;
    addVariant(this.groups, key, row, () => take);
  }

  find(value: TableResult): TableResult {
    if (this.unknown || value === UNKNOWN_RESULT) return UNKNOWN_RESULT;
    if (value instanceof FormulaError) return value;
    const key = cellKeyOf(value);
    // MATCH of an empty value, and wildcards in text, are not plain equality. Text over 255
    // characters is #VALUE! in Excel's MATCH: no value is stored rather than a different one.
    if (
      !key ||
      (key.type === "text" && (WILDCARD.test(key.value) || tooLongForCriteria(key.value)))
    ) {
      return UNKNOWN_RESULT;
    }
    const matches = matchingVariants(this.groups.get(groupOf(key)), key);
    if (!matches) return UNKNOWN_RESULT;
    if (matches.length === 0) return NA;
    let first = matches[0]!;
    for (const match of matches) if (match.firstRow < first.firstRow) first = match;
    const taken = readCell(first.data);
    // INDEX of an empty cell shows 0 as a result, but reads as empty inside other functions.
    if (taken === null || taken === undefined) return UNKNOWN_RESULT;
    return taken;
  }
}

interface CriteriaTotals {
  count: number;
  sum: number;
  numbers: number;
  error: FormulaError | undefined;
  unknown: boolean;
}

/** Text Excel may read as a number, a date, a time or a boolean in a criteria. */
const NUMBER_LIKE = /^\s*[+-]?(?:\d[\d\s,.]*|[\d\s,]*\.\d+)(?:e[+-]?\d+)?\s*%?\s*$/i;
/** A digit next to a date or time separator: `-`, `/`, `:`, `.` or a space. */
const DATE_SEPARATOR_DIGIT = /\d[\s/\-:.]|[\s/\-:.]\d/;
/**
 * Month names Excel may read in a date, in English, French, German, Spanish, Italian, Portuguese
 * and Dutch, lowercase and without accents. A word counts as a month when it is 3 letters or more
 * of the start of one of these, so "janv", "févr", "Mär", "dez", "ene", "gen" and "okt" do; a
 * code that happens to read as one, such as "MAR-12", is taken as a possible date.
 */
const MONTH_NAMES = [
  // English
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
  // French
  "janvier",
  "fevrier",
  "mars",
  "avril",
  "mai",
  "juin",
  "juillet",
  "aout",
  "septembre",
  "octobre",
  "novembre",
  "decembre",
  // German, with the Austrian "Jänner"
  "januar",
  "janner",
  "februar",
  "marz",
  "april",
  "mai",
  "juni",
  "juli",
  "august",
  "september",
  "oktober",
  "november",
  "dezember",
  // Spanish
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "setiembre",
  "octubre",
  "noviembre",
  "diciembre",
  // Italian
  "gennaio",
  "febbraio",
  "marzo",
  "aprile",
  "maggio",
  "giugno",
  "luglio",
  "agosto",
  "settembre",
  "ottobre",
  "novembre",
  "dicembre",
  // Portuguese
  "janeiro",
  "fevereiro",
  "marco",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
  // Dutch
  "januari",
  "februari",
  "maart",
  "april",
  "mei",
  "juni",
  "juli",
  "augustus",
  "september",
  "oktober",
  "november",
  "december",
];
const MONTH_WORDS = new Set([
  // Dutch abbreviates "maart" as "mrt".
  "mrt",
  ...MONTH_NAMES.flatMap((name) =>
    Array.from({ length: name.length - 2 }, (_, index) => name.slice(0, index + 3)),
  ),
]);
function isMonthWord(word: string) {
  return MONTH_WORDS.has(word.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase());
}
const TIME_SUFFIX = /^(?:am|pm|a|p)$/i;

/**
 * Text Excel may read as a date or a time: a digit next to a separator, and no letters other than
 * month names (see {@link MONTH_NAMES}) and, right after a digit, am/pm. "Jan-26", "5 Jan", "1-2" and "12:30 pm"
 * are date-like; "P-2611" and "INV-2026-001" are plain text.
 */
export function textMayReadAsDate(text: string) {
  if (!DATE_SEPARATOR_DIGIT.test(text)) return false;
  for (const word of text.matchAll(/\p{L}+/gu)) {
    if (isMonthWord(word[0])) continue;
    const before = text.slice(0, word.index).trimEnd();
    if (TIME_SUFFIX.test(word[0]) && /\d$/.test(before)) continue;
    return false;
  }
  return true;
}

/**
 * Excel's MATCH, COUNTIF, SUMIF and AVERAGEIF give #VALUE! for a lookup value or criteria of text
 * longer than 255 characters (measured in Excel 16.115).
 */
const EXCEL_MAX_CRITERIA_TEXT = 255;
function tooLongForCriteria(text: string) {
  return text.length > EXCEL_MAX_CRITERIA_TEXT;
}

function criteriaTextIsPlain(text: string) {
  return !(
    text === "" ||
    WILDCARD.test(text) ||
    /^[<>=]/.test(text) ||
    NUMBER_LIKE.test(text) ||
    textMayReadAsDate(text) ||
    /^(true|false)$/i.test(text.trim())
  );
}

/**
 * `COUNTIF(where, x)`, `SUMIF(where, x, values)` and `AVERAGEIF(where, x, values)` for equality
 * criteria: per-key counts and sums of the rows fed so far. Criteria with a comparison, wildcards,
 * or text Excel may read as a number store no value.
 */
export class CriteriaIndex {
  private readonly groups = new Map<string, Variant<CriteriaTotals>[]>();
  private unknown = false;
  /** Text in `where` that a numeric criteria could match. */
  private numberLikeText = false;
  private row = 0;

  feed(where: CellData, value: CellData) {
    const row = this.row++;
    if (this.unknown) return;
    const key = readCell(where);
    if (key === UNKNOWN_RESULT) {
      this.unknown = true;
      return;
    }
    if (key instanceof FormulaError) return;
    const cellKey = cellKeyOf(key);
    if (!cellKey) return;
    if (cellKey.type === "text" && !criteriaTextIsPlain(cellKey.value)) this.numberLikeText = true;
    const totals = addVariant(this.groups, cellKey, row, () => ({
      count: 0,
      sum: 0,
      numbers: 0,
      error: undefined as FormulaError | undefined,
      unknown: false,
    })).data;
    totals.count += 1;
    const read = readCell(value);
    if (read === UNKNOWN_RESULT) totals.unknown = true;
    else if (read instanceof FormulaError) totals.error ??= read;
    else if (typeof read === "number" && Number.isFinite(read)) {
      totals.sum += read;
      totals.numbers += 1;
    } else if (read instanceof Date) {
      totals.sum += toExcelSerial(read);
      totals.numbers += 1;
    }
  }

  compute(name: "COUNTIF" | "SUMIF" | "AVERAGEIF", criteria: TableResult): TableResult {
    if (this.unknown || criteria === UNKNOWN_RESULT) return UNKNOWN_RESULT;
    if (criteria instanceof FormulaError) return criteria;
    const key = cellKeyOf(criteria);
    if (!key || key.type === "boolean") return UNKNOWN_RESULT;
    // A long cell in `where` can still match a short criteria; only the criteria side is limited.
    if (key.type === "text" && (!criteriaTextIsPlain(key.value) || tooLongForCriteria(key.value))) {
      return UNKNOWN_RESULT;
    }
    if (key.type === "number" && this.numberLikeText) return UNKNOWN_RESULT;
    const matches = matchingVariants(this.groups.get(groupOf(key)), key);
    if (!matches) return UNKNOWN_RESULT;
    let count = 0;
    let sum = 0;
    let numbers = 0;
    for (const { data } of matches) {
      if (data.unknown) return UNKNOWN_RESULT;
      if (data.error && name !== "COUNTIF") return data.error;
      count += data.count;
      sum += data.sum;
      numbers += data.numbers;
    }
    if (name === "COUNTIF") return count;
    if (name === "SUMIF") return Number.isFinite(sum) ? sum : UNKNOWN_RESULT;
    return numbers === 0 ? DIV_0 : sum / numbers;
  }
}

/** One column folded for SUM, AVERAGE, MIN, MAX, COUNT and COUNTA. */
export class StatsAccumulator {
  readonly stats: FormulaRangeStats = createFormulaRangeStats();

  feed(cell: CellData) {
    stepFormulaRangeStats(this.stats, cell);
  }
}
