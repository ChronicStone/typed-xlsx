import {
  FormulaError,
  formulaCell,
  getCellPrimitiveValue,
  isFormulaCell,
  type CellData,
} from "../cell-data";
import { toExcelSerial } from "../excel-date";
import type { PrimitiveCellValue } from "../schema/builder";
import type { FormulaExpr, FormulaFunctionExpr, FormulaScopeAggregateName } from "./expr";
import type { FormulaTableEvaluator } from "../workbook/internal/cross-table";
import { UNKNOWN_RESULT, type TableResult } from "./table-data";

/**
 * Cell values a formula reads. A formula cell is passed as is: its cached value is used, and one
 * with no cached value (Excel computes it on open) makes every result that reads it unknown.
 */
export interface FormulaEvaluationContext {
  getColumnValue(columnId: string): CellData;
  getColumnSeries(columnId: string): CellData[];
  getScopeValues(scopeId: string): CellData[];
  /** A column range already folded into stats (summary formulas); read instead of the series. */
  getColumnRangeStats?(columnId: string): FormulaRangeStats;
  /** Data of the tables read with `.uses()`. Without it, formulas that read them are unknown. */
  tables?: FormulaTableEvaluator;
  /** The cell `refs.summary(columnId)` reads, in a summary formula. */
  getSummaryValue?(columnId: string): CellData | undefined;
}

/**
 * Marks a result this evaluator cannot compute with certainty: Excel might compute another value
 * or an error it does not model (`#VALUE!` from text Excel may read as a date, locale-dependent
 * text…). It propagates through every operation, and the public entry point turns it into "no
 * cached value" so Excel computes the cell when the file is opened.
 */
const UNKNOWN = Symbol("unknown");
type Unknown = typeof UNKNOWN;
/** An error the evaluator is certain of. Like in Excel, it propagates through operations. */
type Evaluated = PrimitiveCellValue | FormulaError | Unknown;

const DIV_0 = new FormulaError("#DIV/0!");

function isError(value: Evaluated): value is FormulaError {
  return value instanceof FormulaError;
}

/**
 * The first unknown or error among values evaluated in order, as Excel reports the first error
 * of a function's arguments. An unknown before an error wins: it may be an error itself.
 */
function firstProblem(values: readonly Evaluated[]): Unknown | FormulaError | undefined {
  for (const value of values) {
    if (value === UNKNOWN || isError(value)) return value;
  }
  return undefined;
}

/**
 * `firstProblem` for a function's arguments. Text before an error may itself fail to convert
 * (`POWER("a", 1/0)`), and which error Excel reports then is not certain.
 */
function firstArgumentProblem(values: readonly Evaluated[]): Unknown | FormulaError | undefined {
  let sawText = false;
  for (const value of values) {
    if (value === UNKNOWN) return UNKNOWN;
    if (isError(value)) return sawText ? UNKNOWN : value;
    sawText ||= typeof value === "string";
  }
  return undefined;
}

type AggregateName = FormulaScopeAggregateName;

const DECIMAL_TEXT = /^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?\s*$/;

/** Excel reads text as a number to 15 significant digits; JavaScript keeps up to 17. */
const EXCEL_SIGNIFICANT_DIGITS = 15;

/** Significant digits of decimal text: its mantissa without leading or trailing zeros. */
function significantDigits(text: string) {
  const mantissa = text
    .trim()
    .replace(/^[+-]/, "")
    .replace(/[eE].*$/, "")
    .replace(".", "");
  return mantissa.replace(/^0+/, "").replace(/0+$/, "").length;
}

/**
 * Computes the value Excel would show for a formula: a value, a `FormulaError` Excel is certain to
 * show (`#DIV/0!`), or `undefined` when it is not known to match Excel.
 */
export function evaluateFormulaExpr(
  expr: FormulaExpr<string, string>,
  context: FormulaEvaluationContext,
): PrimitiveCellValue | FormulaError {
  const result = evaluate(expr, context);
  return result === UNKNOWN ? undefined : result;
}

/** A formula cell with no stored value: whatever reads it is unknown. */
const UNKNOWN_CELL = formulaCell("");

/**
 * Evaluates a summary formula whose column ranges (`SUM(A2:A101)`) all cover the summarized
 * column, folded into `stats`. Any single-cell reference is left to Excel.
 */
export function evaluateSummaryFormulaExpr(
  expr: FormulaExpr<string, string>,
  stats: FormulaRangeStats,
  reads: Pick<FormulaEvaluationContext, "tables" | "getSummaryValue"> = {},
): PrimitiveCellValue | FormulaError {
  return evaluateFormulaExpr(expr, {
    getColumnValue: () => UNKNOWN_CELL,
    getColumnSeries: () => [UNKNOWN_CELL],
    getScopeValues: () => [UNKNOWN_CELL],
    getColumnRangeStats: () => stats,
    ...reads,
  });
}

function evaluate(expr: FormulaExpr<string, string>, context: FormulaEvaluationContext): Evaluated {
  if (expr.kind === "literal") {
    return expr.value;
  }

  if (expr.kind === "ref") {
    return cellValue(context.getColumnValue(expr.columnId));
  }

  if (expr.kind === "series") {
    return UNKNOWN;
  }

  if (expr.kind === "collection-aggregate") {
    return reduceFormulaRange(expr.aggregate, columnRangeStats(context, expr.target.columnId));
  }

  if (expr.kind === "scope-aggregate") {
    return reduceFormulaRange(expr.aggregate, foldRange(context.getScopeValues(expr.scopeId)));
  }

  if (expr.kind === "function") {
    return evaluateFunction(expr, context);
  }

  if (expr.kind === "table-range") {
    // A whole column as a value is a spill; one summary cell is a value.
    if (expr.summary === undefined) return UNKNOWN;
    const cell = context.tables?.summaryCell(expr);
    return cell === undefined ? UNKNOWN : cellValue(cell);
  }

  if (expr.kind === "summary-ref") {
    const cell = context.getSummaryValue?.(expr.columnId);
    return cell === undefined ? UNKNOWN : cellValue(cell);
  }

  return evaluateBinary(expr.op, evaluate(expr.left, context), evaluate(expr.right, context));
}

function fromTableResult(value: TableResult): Evaluated {
  return value === UNKNOWN_RESULT ? UNKNOWN : value;
}

function toTableResult(value: Evaluated): TableResult {
  return value === UNKNOWN ? UNKNOWN_RESULT : value;
}

/**
 * `INDEX(take, MATCH(is, where, 0))` and the criteria functions over a bound table, or `undefined`
 * when `expr` is not one of them.
 */
function evaluateTableFunction(
  expr: FormulaFunctionExpr<string, string>,
  context: FormulaEvaluationContext,
): Evaluated | undefined {
  const [first, second, third] = expr.args;
  if (first?.kind !== "table-range" || first.summary !== undefined) return undefined;
  const tables = context.tables;

  if (expr.name === "INDEX" && expr.args.length === 2 && second?.kind === "function") {
    const [value, where, mode] = second.args;
    if (
      second.name !== "MATCH" ||
      second.args.length !== 3 ||
      !value ||
      where?.kind !== "table-range" ||
      mode?.kind !== "literal" ||
      mode.value !== 0
    ) {
      return UNKNOWN;
    }
    if (!tables) return UNKNOWN;
    return fromTableResult(tables.lookup(first, where, toTableResult(evaluate(value, context))));
  }

  if (expr.name === "COUNTIF" || expr.name === "SUMIF" || expr.name === "AVERAGEIF") {
    const values = third?.kind === "table-range" ? third : undefined;
    if (!second || (third && !values) || values?.summary !== undefined || !tables) return UNKNOWN;
    if (expr.name === "COUNTIF" && third) return UNKNOWN;
    return fromTableResult(
      tables.criteria(expr.name, first, toTableResult(evaluate(second, context)), values),
    );
  }

  return undefined;
}

function evaluateFunction(
  expr: FormulaFunctionExpr<string, string>,
  context: FormulaEvaluationContext,
): Evaluated {
  if (expr.name === "IF") {
    const [condition, whenTrue, whenFalse] = expr.args;
    if (!condition || !whenTrue || !whenFalse) {
      return UNKNOWN;
    }

    const test = toCondition(evaluate(condition, context));
    if (test === UNKNOWN || isError(test)) {
      return test;
    }

    return evaluate(test ? whenTrue : whenFalse, context);
  }

  if (expr.name === "IFERROR" || expr.name === "_xlfn.IFNA") {
    const [valueExpr, fallbackExpr] = expr.args;
    if (!valueExpr || !fallbackExpr || expr.args.length !== 2) {
      return UNKNOWN;
    }

    // IFNA catches only #N/A; IFERROR catches every error.
    const value = evaluate(valueExpr, context);
    const caught =
      isError(value) && (expr.name === "IFERROR" || (value as FormulaError).code === "#N/A");
    return caught ? evaluate(fallbackExpr, context) : value;
  }

  if (expr.name === "ROUND") {
    const [valueExpr, decimalsExpr] = expr.args;
    if (!valueExpr) {
      return UNKNOWN;
    }

    const args: Evaluated[] = [
      evaluate(valueExpr, context),
      decimalsExpr ? evaluate(decimalsExpr, context) : 0,
    ];
    const problem = firstArgumentProblem(args);
    if (problem !== undefined) {
      return problem;
    }

    const value = toNumber(args[0]!);
    const decimals = toNumber(args[1]!);
    if (value === UNKNOWN || decimals === UNKNOWN) {
      return UNKNOWN;
    }

    return roundHalfAwayFromZero(value, decimals);
  }

  if (expr.name === "AND" || expr.name === "OR") {
    if (expr.args.length === 0) {
      return UNKNOWN;
    }

    const conditions = expr.args.map((arg) => toCondition(evaluate(arg, context)));
    const problem = firstProblem(conditions);
    if (problem !== undefined) {
      return problem;
    }

    return expr.name === "AND" ? conditions.every(Boolean) : conditions.some(Boolean);
  }

  if (expr.name === "NOT") {
    const [valueExpr] = expr.args;
    const condition = valueExpr ? toCondition(evaluate(valueExpr, context)) : UNKNOWN;
    return condition === UNKNOWN || isError(condition) ? condition : !condition;
  }

  const table = evaluateTableFunction(expr, context);
  if (table !== undefined) return table;

  if (isAggregateName(expr.name)) {
    return aggregateArguments(expr.name, expr.args, context);
  }

  const scalar = SCALAR_FUNCTIONS[expr.name];
  if (!scalar) {
    // TODAY, NOW, TEXT, criteria functions, `fx.call`: Excel computes them on open.
    return UNKNOWN;
  }

  if (scalar.arity !== undefined && expr.args.length !== scalar.arity) {
    return UNKNOWN;
  }

  const args = expr.args.map((arg) => evaluate(arg, context));
  if (expr.name === "ISBLANK" && isError(args[0]!)) {
    // An error is a value, not an empty cell.
    return false;
  }

  const problem = firstArgumentProblem(args);
  if (problem !== undefined) {
    return problem;
  }

  return scalar.run(args as PrimitiveCellValue[], expr.args);
}

const AGGREGATE_NAMES = /* @__PURE__ */ new Set<string>([
  "AVERAGE",
  "COUNT",
  "COUNTA",
  "MAX",
  "MIN",
  "SUM",
]);

function isAggregateName(name: string): name is AggregateName {
  return AGGREGATE_NAMES.has(name);
}

interface ScalarFunction {
  /** Number of arguments; `undefined` for any number. */
  arity: number | undefined;
  run(args: PrimitiveCellValue[], exprs: FormulaExpr<string, string>[]): Evaluated;
}

/**
 * Functions computed from already-evaluated arguments, keyed by the name written in the file.
 * Each one returns UNKNOWN whenever Excel's result is an error or might differ (locale-dependent
 * text, number-to-text conversions of non-integers, dates before 1900-03-01, …).
 */
const SCALAR_FUNCTIONS: Record<string, ScalarFunction | undefined> = {
  ABS: {
    arity: 1,
    run: ([value]) => {
      const number = toNumber(value);
      return number === UNKNOWN ? UNKNOWN : Math.abs(number);
    },
  },
  ISBLANK: {
    arity: 1,
    run: ([value], [expr]) => {
      if (expr?.kind !== "ref") {
        // A literal or a computed result is never an empty cell.
        return false;
      }

      // Empty text may be written as an empty cell or as a text cell: not certain.
      return value === "" ? UNKNOWN : value === null || value === undefined;
    },
  },
  ROUNDUP: { arity: 2, run: ([value, digits]) => roundWith(value, digits, Math.ceil) },
  ROUNDDOWN: { arity: 2, run: ([value, digits]) => roundWith(value, digits, Math.floor) },
  INT: {
    arity: 1,
    run: ([value]) => {
      const number = toNumber(value);
      return number === UNKNOWN ? UNKNOWN : Math.floor(number);
    },
  },
  MOD: {
    arity: 2,
    run: ([value, divisor]) => {
      const number = toNumber(value);
      const by = toNumber(divisor);
      if (number === UNKNOWN || by === UNKNOWN) return UNKNOWN;
      if (by === 0) return DIV_0;
      // Excel's MOD on fractions carries floating-point noise of its own: only integers are certain.
      if (!Number.isSafeInteger(number) || !Number.isSafeInteger(by)) return UNKNOWN;
      return number - by * Math.floor(number / by);
    },
  },
  POWER: {
    arity: 2,
    run: ([base, exponent]) => {
      const a = toNumber(base);
      const b = toNumber(exponent);
      if (a === UNKNOWN || b === UNKNOWN || (a === 0 && b <= 0)) return UNKNOWN;
      const result = a ** b;
      return Number.isFinite(result) ? result : UNKNOWN;
    },
  },
  SQRT: {
    arity: 1,
    run: ([value]) => {
      const number = toNumber(value);
      return number === UNKNOWN || number < 0 ? UNKNOWN : Math.sqrt(number);
    },
  },
  CONCATENATE: {
    arity: undefined,
    run: (values) => {
      const texts = values.map(toText);
      return texts.includes(UNKNOWN) ? UNKNOWN : texts.join("");
    },
  },
  LEN: {
    arity: 1,
    run: ([value]) => {
      const text = toText(value);
      return text === UNKNOWN || HAS_SURROGATE.test(text) ? UNKNOWN : text.length;
    },
  },
  LEFT: { arity: 2, run: ([value, count]) => sliceText(value, count, (t, n) => t.slice(0, n)) },
  RIGHT: {
    arity: 2,
    run: ([value, count]) => sliceText(value, count, (t, n) => (n === 0 ? "" : t.slice(-n))),
  },
  UPPER: { arity: 1, run: ([value]) => mapAsciiText(value, (text) => text.toUpperCase()) },
  LOWER: { arity: 1, run: ([value]) => mapAsciiText(value, (text) => text.toLowerCase()) },
  TRIM: {
    arity: 1,
    run: ([value]) =>
      mapAsciiText(value, (text) => text.replace(/^ +| +$/g, "").replace(/ {2,}/g, " ")),
  },
  DATE: {
    arity: 3,
    run: ([year, month, day]) => {
      const y = toNumber(year);
      const m = toNumber(month);
      const d = toNumber(day);
      if (y === UNKNOWN || m === UNKNOWN || d === UNKNOWN) return UNKNOWN;
      // Excel adds 1900 to years 0 to 1899.
      const fullYear = Math.trunc(y) < 1900 ? Math.trunc(y) + 1900 : Math.trunc(y);
      if (fullYear < 1900 || fullYear > 9999) return UNKNOWN;
      return serialFromUtc(Date.UTC(fullYear, Math.trunc(m) - 1, Math.trunc(d)));
    },
  },
  YEAR: { arity: 1, run: ([value]) => datePart(value, (date) => date.getUTCFullYear()) },
  MONTH: { arity: 1, run: ([value]) => datePart(value, (date) => date.getUTCMonth() + 1) },
  DAY: { arity: 1, run: ([value]) => datePart(value, (date) => date.getUTCDate()) },
  EOMONTH: {
    arity: 2,
    run: ([value, months]) => {
      const date = toDate(value);
      const offset = toNumber(months);
      if (date === UNKNOWN || offset === UNKNOWN) return UNKNOWN;
      return serialFromUtc(
        Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + Math.trunc(offset) + 1, 0),
      );
    },
  },
};

const HAS_SURROGATE = /[\uD800-\uDFFF]/;
const DAY_MS = 86_400_000;
const EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30);
/** Serial 61, 1900-03-01: before it, Excel's day count includes a 1900-02-29 that never was. */
const FIRST_CERTAIN_SERIAL = 61;
const LAST_SERIAL = 2_958_465; // 9999-12-31

function serialFromUtc(time: number): Evaluated {
  const serial = (time - EXCEL_EPOCH_MS) / DAY_MS;
  return serial >= FIRST_CERTAIN_SERIAL && serial <= LAST_SERIAL ? serial : UNKNOWN;
}

function toDate(value: PrimitiveCellValue): Date | Unknown {
  const serial = toNumber(value);
  if (serial === UNKNOWN || serial < FIRST_CERTAIN_SERIAL || serial > LAST_SERIAL + 1) {
    return UNKNOWN;
  }

  return new Date(EXCEL_EPOCH_MS + Math.floor(serial) * DAY_MS);
}

function datePart(value: PrimitiveCellValue, part: (date: Date) => number): Evaluated {
  const date = toDate(value);
  return date === UNKNOWN ? UNKNOWN : part(date);
}

function roundWith(
  value: PrimitiveCellValue,
  decimals: PrimitiveCellValue,
  roundMagnitude: (scaled: number) => number,
): Evaluated {
  const number = toNumber(value);
  const digits = toNumber(decimals);
  if (number === UNKNOWN || digits === UNKNOWN) {
    return UNKNOWN;
  }

  // Same decimal-string scaling as ROUND, applied to the magnitude: ROUNDUP goes away from zero.
  // A value that is not exactly its 15-digit form (0.1 + 0.2) may round either way in Excel.
  const magnitude = String(Number(Math.abs(number).toPrecision(15)));
  const places = Math.trunc(digits);
  if (magnitude.includes("e") || Number(magnitude) !== Math.abs(number)) {
    return UNKNOWN;
  }

  const shifted = roundMagnitude(Number(`${magnitude}e${places}`));
  const text = String(shifted);
  if (!Number.isFinite(shifted) || text.includes("e")) {
    return UNKNOWN;
  }

  const rounded = Number(`${text}e${-places}`);
  if (!Number.isFinite(rounded)) {
    return UNKNOWN;
  }

  return number < 0 && rounded !== 0 ? -rounded : rounded;
}

/**
 * Value as Excel turns it into text. Numbers only when they are integers below 1E+15: other
 * numbers print with Excel's 15-digit general format (`1.5`, `1E+15`), which is not reproduced here.
 */
function toText(value: PrimitiveCellValue): string | Unknown {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  const number = value instanceof Date ? toExcelSerial(value) : value;
  return Number.isSafeInteger(number) && Math.abs(number) < 1e15 ? String(number) : UNKNOWN;
}

function sliceText(
  value: PrimitiveCellValue,
  count: PrimitiveCellValue,
  slice: (text: string, count: number) => string,
): Evaluated {
  const text = toText(value);
  const n = toNumber(count);
  if (text === UNKNOWN || n === UNKNOWN || n < 0 || HAS_SURROGATE.test(text)) {
    return UNKNOWN;
  }

  return slice(text, Math.trunc(n));
}

/** Case mapping and trimming are only certain on ASCII text (Excel's rules differ beyond it). */
function mapAsciiText(value: PrimitiveCellValue, map: (text: string) => string): Evaluated {
  const text = toText(value);
  // oxlint-disable-next-line no-control-regex
  return text === UNKNOWN || !/^[\x00-\x7F]*$/.test(text) ? UNKNOWN : map(text);
}

/**
 * A referenced cell's value. A formula cell without a cached value is unknown, and so is one whose
 * result is empty: a formula is never an empty cell (Excel reads `=A2` of an empty A2 as 0, and
 * ISBLANK and COUNTA see a formula), so reading it as empty would cache wrong results.
 */
function cellValue(value: CellData): Evaluated {
  if (isFormulaCell(value)) {
    if (value.error) return new FormulaError(value.error);
    return value.value === undefined || value.value === null ? UNKNOWN : value.value;
  }

  // Rich text reads as its plain text.
  return getCellPrimitiveValue(value);
}

function evaluateBinary(
  op: Extract<FormulaExpr<string, string>, { kind: "binary" }>["op"],
  left: Evaluated,
  right: Evaluated,
): Evaluated {
  // Arithmetic converts each operand in turn, and text that does not convert is an error of its
  // own: an operand that does not convert for certain hides any error to its right.
  const arithmetic = op === "+" || op === "-" || op === "*" || op === "/";
  const problem = firstProblem(
    arithmetic && left !== UNKNOWN && !isError(left) && toNumber(left) === UNKNOWN
      ? [UNKNOWN]
      : [left, right],
  );
  if (problem !== undefined) {
    return problem;
  }

  if (op === "=" || op === "<>" || op === ">" || op === ">=" || op === "<" || op === "<=") {
    const order = compareValues(left as PrimitiveCellValue, right as PrimitiveCellValue);
    if (order === UNKNOWN) {
      return UNKNOWN;
    }

    if (op === "=") return order === 0;
    if (op === "<>") return order !== 0;
    if (op === ">") return order > 0;
    if (op === ">=") return order >= 0;
    if (op === "<") return order < 0;
    return order <= 0;
  }

  const leftNumber = toNumber(left);
  const rightNumber = toNumber(right);
  if (leftNumber === UNKNOWN || rightNumber === UNKNOWN) {
    return UNKNOWN;
  }

  if (op === "/" && rightNumber === 0) {
    return DIV_0;
  }

  const result =
    op === "+"
      ? leftNumber + rightNumber
      : op === "-"
        ? leftNumber - rightNumber
        : op === "*"
          ? leftNumber * rightNumber
          : leftNumber / rightNumber;

  return Number.isFinite(result) ? result : UNKNOWN;
}

/**
 * Excel's ROUND: half away from zero, applied to the decimal value Excel shows
 * (15 significant digits), so ROUND(1.005, 2) is 1.01 and ROUND(-2.5, 0) is -3.
 */
function roundHalfAwayFromZero(value: number, decimals: number): Evaluated {
  const digits = Math.trunc(decimals);
  const magnitude = String(Number(Math.abs(value).toPrecision(15)));
  if (magnitude.includes("e")) {
    return UNKNOWN;
  }

  const shifted = Math.round(Number(`${magnitude}e${digits}`));
  const text = String(shifted);
  if (!Number.isFinite(shifted) || text.includes("e")) {
    return UNKNOWN;
  }

  const rounded = Number(`${text}e${-digits}`);
  if (!Number.isFinite(rounded)) {
    return UNKNOWN;
  }

  return value < 0 && rounded !== 0 ? -rounded : rounded;
}

/**
 * A cell range folded into what Excel's range aggregates read. Excel ignores text, booleans and
 * blanks in a range; only numbers (and dates) count. Folding cell by cell lets a summary formula
 * over a whole column keep five numbers instead of every cell.
 */
export interface FormulaRangeStats {
  /** A cell's value is not known: every aggregate of the range is unknown. */
  unknown: boolean;
  /** The first error in the range, which SUM, AVERAGE, MIN and MAX return. */
  error: FormulaError | undefined;
  count: number;
  sum: number;
  min: number | undefined;
  max: number | undefined;
  nonEmpty: number;
  /** Empty text may be written as an empty cell or as a text cell, so COUNTA is not certain. */
  emptyText: boolean;
}

export function createFormulaRangeStats(): FormulaRangeStats {
  return {
    unknown: false,
    error: undefined,
    count: 0,
    sum: 0,
    min: undefined,
    max: undefined,
    nonEmpty: 0,
    emptyText: false,
  };
}

export function stepFormulaRangeStats(stats: FormulaRangeStats, cell: CellData) {
  if (stats.unknown) return;
  const value = cellValue(cell);
  if (value === UNKNOWN) {
    stats.unknown = true;
    return;
  }

  if (isError(value)) {
    stats.error ??= value;
    stats.nonEmpty += 1;
    return;
  }

  if (value === "") {
    // A formula is never empty to COUNTA, whatever it shows. Plain empty text may be written as an
    // empty cell or as a text cell, so COUNTA over it is not certain.
    if (isFormulaCell(cell)) stats.nonEmpty += 1;
    else stats.emptyText = true;
    return;
  }

  if (value === null || value === undefined) return;
  stats.nonEmpty += 1;
  const number = rangeNumber(value);
  if (number === undefined) return;
  stats.count += 1;
  stats.sum += number;
  stats.min = stats.min === undefined || number < stats.min ? number : stats.min;
  stats.max = stats.max === undefined || number > stats.max ? number : stats.max;
}

function foldRange(cells: CellData[]): FormulaRangeStats {
  const stats = createFormulaRangeStats();
  for (const cell of cells) stepFormulaRangeStats(stats, cell);
  return stats;
}

function columnRangeStats(context: FormulaEvaluationContext, columnId: string) {
  return context.getColumnRangeStats?.(columnId) ?? foldRange(context.getColumnSeries(columnId));
}

/** Excel's range aggregate: COUNT skips errors, COUNTA counts them, the others return the first. */
export function reduceFormulaRange(
  aggregate: AggregateName,
  stats: FormulaRangeStats,
): PrimitiveCellValue | FormulaError | Unknown {
  if (stats.unknown) return UNKNOWN;
  if (aggregate === "COUNTA") return stats.emptyText ? UNKNOWN : stats.nonEmpty;
  if (aggregate === "COUNT") return stats.count;
  if (stats.error) return stats.error;
  return reduceNumbers(aggregate, stats);
}

/**
 * Aggregate over function arguments (`fx.sum(a, b)`). A column reference acts
 * like a range cell; any other argument is a typed-in value, so numeric text and
 * booleans are converted and other text is an error in Excel.
 */
function aggregateArguments(
  aggregate: AggregateName,
  args: FormulaExpr<string, string>[],
  context: FormulaEvaluationContext,
): Evaluated {
  const stats = createFormulaRangeStats();
  for (const arg of args) {
    if (arg.kind === "series" || (arg.kind === "table-range" && arg.summary === undefined)) {
      // A range argument (`A2:A9`): range rules, folded with the other arguments.
      const range =
        arg.kind === "series"
          ? columnRangeStats(context, arg.columnId)
          : context.tables?.rangeStats(arg);
      if (!range) return UNKNOWN;
      if (range.unknown) return UNKNOWN;
      if (range.error && aggregate !== "COUNT" && aggregate !== "COUNTA") return range.error;
      stats.emptyText ||= range.emptyText;
      stats.nonEmpty += range.nonEmpty;
      if (range.count > 0) {
        stats.count += range.count;
        stats.sum += range.sum;
        stats.min = Math.min(stats.min ?? range.min!, range.min!);
        stats.max = Math.max(stats.max ?? range.max!, range.max!);
      }
      continue;
    }

    const value = evaluate(arg, context);
    if (value === UNKNOWN) {
      return UNKNOWN;
    }

    if (isError(value)) {
      if (aggregate === "COUNT") continue;
      if (aggregate === "COUNTA") {
        stats.nonEmpty += 1;
        continue;
      }
      return value;
    }

    if (arg.kind === "ref") {
      // A cell reference counts like a range cell.
      stepFormulaRangeStats(stats, value);
      continue;
    }

    // Any other argument is a value, so COUNTA counts it.
    if (aggregate === "COUNTA") {
      stats.nonEmpty += 1;
      continue;
    }

    if (value === null || value === undefined) {
      continue;
    }

    const number = toNumber(value);
    if (number === UNKNOWN) {
      if (aggregate === "COUNT" && typeof value === "string") {
        continue;
      }
      return UNKNOWN;
    }
    stats.count += 1;
    stats.sum += number;
    stats.min = stats.min === undefined || number < stats.min ? number : stats.min;
    stats.max = stats.max === undefined || number > stats.max ? number : stats.max;
  }

  if (aggregate === "COUNTA") return stats.emptyText ? UNKNOWN : stats.nonEmpty;
  return reduceNumbers(aggregate, stats);
}

function reduceNumbers(
  aggregate: Exclude<AggregateName, "COUNTA">,
  stats: Pick<FormulaRangeStats, "count" | "sum" | "min" | "max">,
): Evaluated {
  if (aggregate === "COUNT") {
    return stats.count;
  }

  if (aggregate === "AVERAGE" && stats.count === 0) {
    return DIV_0;
  }

  const result =
    aggregate === "SUM"
      ? stats.sum
      : aggregate === "AVERAGE"
        ? stats.sum / stats.count
        : stats.count === 0
          ? 0
          : aggregate === "MIN"
            ? stats.min!
            : stats.max!;

  return Number.isFinite(result) ? result : UNKNOWN;
}

function rangeNumber(value: PrimitiveCellValue): number | undefined {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : undefined;
  }

  return value instanceof Date ? toExcelSerial(value) : undefined;
}

/**
 * Excel's comparison order: numbers < text < booleans. Types are never
 * converted into each other (so "12" = 12 is FALSE); a blank takes the type of
 * the other side (0, "" or FALSE). Text compares case-insensitively.
 */
function compareValues(left: PrimitiveCellValue, right: PrimitiveCellValue): number | Unknown {
  const leftBlank = left === null || left === undefined;
  const rightBlank = right === null || right === undefined;
  if (leftBlank && rightBlank) {
    return 0;
  }

  const leftType = comparisonType(left);
  const rightType = comparisonType(right);
  const type = leftBlank ? rightType : leftType;
  if (leftType !== rightType && !leftBlank && !rightBlank) {
    return leftType < rightType ? -1 : 1;
  }

  const a = leftBlank ? blankFor(type) : normalize(left);
  const b = rightBlank ? blankFor(type) : normalize(right);

  if (typeof a === "number" && typeof b === "number") {
    if (a === b) {
      return 0;
    }

    // Excel compares at 15 significant digits; near-equal doubles are not safe to call.
    return a.toPrecision(15) === b.toPrecision(15) ? UNKNOWN : a < b ? -1 : 1;
  }

  if (typeof a === "string" && typeof b === "string") {
    const aText = a.toLowerCase();
    const bText = b.toLowerCase();
    if (aText === bText) {
      return 0;
    }

    // Excel orders text by locale collation; only plain letters, digits and spaces are certain.
    return PLAIN_TEXT.test(aText) && PLAIN_TEXT.test(bText) ? (aText < bText ? -1 : 1) : UNKNOWN;
  }

  if (typeof a === "boolean" && typeof b === "boolean") {
    return a === b ? 0 : a ? 1 : -1;
  }

  return UNKNOWN;
}

const PLAIN_TEXT = /^[a-z0-9 ]*$/;

function comparisonType(value: PrimitiveCellValue) {
  if (typeof value === "string") return 1;
  if (typeof value === "boolean") return 2;
  return 0;
}

function blankFor(type: number) {
  return type === 1 ? "" : type === 2 ? false : 0;
}

function normalize(value: PrimitiveCellValue) {
  return value instanceof Date ? toExcelSerial(value) : value;
}

/** Condition of IF/AND/OR/NOT: booleans and numbers only; text is not converted. */
function toCondition(value: Evaluated): boolean | FormulaError | Unknown {
  if (value === UNKNOWN || isError(value)) {
    return value;
  }

  if (typeof value === "boolean") {
    return value;
  }

  if (value === null || value === undefined) {
    return false;
  }

  const number = toNumber(value);
  if (typeof value === "string" || number === UNKNOWN) {
    return UNKNOWN;
  }

  return number !== 0;
}

/**
 * Arithmetic conversion: blank is 0, booleans 1/0, numeric text its number. Other text is an
 * error in Excel, or a date it parses: unknown either way.
 */
function toNumber(value: Evaluated): number | Unknown {
  if (value === UNKNOWN || isError(value)) {
    return UNKNOWN;
  }

  if (value === null || value === undefined) {
    return 0;
  }

  if (typeof value === "number") {
    return Number.isFinite(value) ? value : UNKNOWN;
  }

  if (typeof value === "boolean") {
    return value ? 1 : 0;
  }

  if (value instanceof Date) {
    return toExcelSerial(value);
  }

  if (!DECIMAL_TEXT.test(value) || significantDigits(value) > EXCEL_SIGNIFICANT_DIGITS) {
    return UNKNOWN;
  }

  const number = Number(value);
  return Number.isFinite(number) ? number : UNKNOWN;
}

/**
 * A range aggregate over cells folded into `stats`, as Excel computes it, or `undefined` when it is
 * not certain to match Excel.
 */
export function aggregateFormulaRange(
  aggregate: FormulaScopeAggregateName,
  stats: FormulaRangeStats,
): PrimitiveCellValue | FormulaError {
  const result = reduceFormulaRange(aggregate, stats);
  return result === UNKNOWN ? undefined : result;
}
