import type { ErrorMessage } from "../core/type-errors";
import { resolveCallFunctionName, type DynamicArrayFunctionName } from "./functions";

/** Aggregates that read every cell of a column group or dynamic block in the current row. */
export type FormulaScopeAggregateName = "AVERAGE" | "COUNT" | "COUNTA" | "MAX" | "MIN" | "SUM";
export interface FormulaLiteralExpr {
  kind: "literal";
  value: string | number | boolean;
}

export interface FormulaRefExpr<TColumnId extends string = string> {
  kind: "ref";
  columnId: TColumnId;
}

export interface FormulaSeriesExpr<TColumnId extends string = string> {
  kind: "series";
  columnId: TColumnId;
}

export interface FormulaCollectionAggregateExpr<TColumnId extends string = string> {
  kind: "collection-aggregate";
  aggregate: "AVERAGE" | "COUNT" | "MAX" | "MIN" | "SUM";
  target: FormulaSeriesExpr<TColumnId>;
}

export interface FormulaScopeAggregateExpr<TScopeId extends string = string> {
  kind: "scope-aggregate";
  aggregate: FormulaScopeAggregateName;
  scopeId: TScopeId;
}

/**
 * A column of a table the schema reads with `.uses()`: its data rows, or one cell of its summary
 * row `summary` (a report table) or of its totals row (a native Excel table). `table` is the name
 * given in `.uses()`; it is bound to a table of the workbook when the table is declared.
 */
export interface FormulaTableRangeExpr {
  kind: "table-range";
  table: string;
  columnId: string;
  summary?: number;
}

/** The summary cell of column `columnId` in the same summary row (summary formulas only). */
export interface FormulaSummaryRefExpr {
  kind: "summary-ref";
  columnId: string;
}

export interface FormulaBinaryExpr<
  TColumnId extends string = string,
  TScopeId extends string = string,
> {
  kind: "binary";
  op: "+" | "-" | "*" | "/" | "=" | "<>" | ">" | ">=" | "<" | "<=";
  left: FormulaExpr<TColumnId, TScopeId>;
  right: FormulaExpr<TColumnId, TScopeId>;
}

export interface FormulaFunctionExpr<
  TColumnId extends string = string,
  TScopeId extends string = string,
> {
  kind: "function";
  /**
   * The Excel function name as written in the file, `_xlfn.` prefix included. `fx` helpers write
   * {@link FormulaFunctionName}; `fx.call` writes any checked name.
   */
  name: string;
  args: FormulaExpr<TColumnId, TScopeId>[];
}

/** Functions the typed `fx` helpers and range methods write. */
export type FormulaFunctionName =
  | "ABS"
  | "AND"
  | "AVERAGE"
  | "AVERAGEIF"
  | "CONCATENATE"
  | "COUNT"
  | "COUNTA"
  | "COUNTBLANK"
  | "COUNTIF"
  | "DATE"
  | "DAY"
  | "EOMONTH"
  | "IF"
  | "IFERROR"
  | "_xlfn.IFNA"
  | "INT"
  | "ISBLANK"
  | "LEFT"
  | "LEN"
  | "LOWER"
  | "MAX"
  | "MIN"
  | "MOD"
  | "MONTH"
  | "NOT"
  | "NOW"
  | "OR"
  | "POWER"
  | "RIGHT"
  | "ROUND"
  | "ROUNDDOWN"
  | "ROUNDUP"
  | "SQRT"
  | "SUM"
  | "SUMIF"
  | "TEXT"
  | "TODAY"
  | "TRIM"
  | "UPPER"
  | "YEAR";

export type FormulaExpr<TColumnId extends string = string, TScopeId extends string = string> =
  | FormulaLiteralExpr
  | FormulaRefExpr<TColumnId>
  | FormulaSeriesExpr<TColumnId>
  | FormulaCollectionAggregateExpr<TColumnId>
  | FormulaScopeAggregateExpr<TScopeId>
  | FormulaBinaryExpr<TColumnId, TScopeId>
  | FormulaFunctionExpr<TColumnId, TScopeId>
  | FormulaTableRangeExpr
  | FormulaSummaryRefExpr;

const FORMULA_RANGE = Symbol("typed-xlsx.formula-range");

/**
 * A block of cells (`row.series(...)` in a formula column, `column.cells()` in a summary). Pass it
 * to `fx.call(...)` for a function that takes a range, such as `STDEV.S` or `SUMIFS`.
 */
export interface FormulaRange<TColumnId extends string = string> {
  readonly [FORMULA_RANGE]: FormulaSeriesExpr<TColumnId> | FormulaTableRangeExpr;
}

/**
 * Functions over a range. `criteria` follows Excel: a value to match (`"paid"`, `0`) or a text
 * with a comparison (`">0"`, `"<>"`); build one from a cell with `fx.concat(">", refs.column("min"))`.
 */
export interface FormulaRangeFunctions<TResult, TCriteria> {
  /** `COUNTA(range)`: cells that are not empty. */
  countA(): TResult;
  /** `COUNTBLANK(range)`: empty cells, and cells holding empty text. */
  countBlank(): TResult;
  /** `COUNTIF(range, criteria)`. */
  countIf(criteria: TCriteria): TResult;
  /** `SUMIF(range, criteria)`: sum of the cells that match. */
  sumIf(criteria: TCriteria): TResult;
  /** `AVERAGEIF(range, criteria)`: average of the cells that match. */
  averageIf(criteria: TCriteria): TResult;
}

export interface FormulaSeriesContext<
  TColumnId extends string = string,
  TScopeId extends string = string,
>
  extends
    FormulaRange<TColumnId>,
    FormulaRangeFunctions<FormulaOperand<TColumnId, TScopeId>, FormulaValue<TColumnId, TScopeId>> {
  sum(): FormulaOperand<TColumnId, TScopeId>;
  average(): FormulaOperand<TColumnId, TScopeId>;
  min(): FormulaOperand<TColumnId, TScopeId>;
  max(): FormulaOperand<TColumnId, TScopeId>;
  count(): FormulaOperand<TColumnId, TScopeId>;
}

export interface FormulaOperand<
  TColumnId extends string = string,
  TScopeId extends string = string,
  TValue = unknown,
> {
  add(right: FormulaValue<TColumnId, TScopeId>): FormulaOperand<TColumnId, TScopeId>;
  sub(right: FormulaValue<TColumnId, TScopeId>): FormulaOperand<TColumnId, TScopeId>;
  mul(right: FormulaValue<TColumnId, TScopeId>): FormulaOperand<TColumnId, TScopeId>;
  div(right: FormulaValue<TColumnId, TScopeId>): FormulaOperand<TColumnId, TScopeId>;
  abs(): FormulaOperand<TColumnId, TScopeId>;
  round(decimals?: number): FormulaOperand<TColumnId, TScopeId>;
  eq(
    right: FormulaComparisonValue<TColumnId, TScopeId, TValue>,
  ): FormulaCondition<TColumnId, TScopeId>;
  neq(
    right: FormulaComparisonValue<TColumnId, TScopeId, TValue>,
  ): FormulaCondition<TColumnId, TScopeId>;
  gt(
    right: FormulaOrderedComparisonValue<TColumnId, TScopeId, TValue>,
  ): FormulaCondition<TColumnId, TScopeId>;
  gte(
    right: FormulaOrderedComparisonValue<TColumnId, TScopeId, TValue>,
  ): FormulaCondition<TColumnId, TScopeId>;
  lt(
    right: FormulaOrderedComparisonValue<TColumnId, TScopeId, TValue>,
  ): FormulaCondition<TColumnId, TScopeId>;
  lte(
    right: FormulaOrderedComparisonValue<TColumnId, TScopeId, TValue>,
  ): FormulaCondition<TColumnId, TScopeId>;
  toExpr(): FormulaExpr<TColumnId, TScopeId>;
}

export interface FormulaCondition<
  TColumnId extends string = string,
  TScopeId extends string = string,
> {
  and(right: FormulaConditionValue<TColumnId, TScopeId>): FormulaCondition<TColumnId, TScopeId>;
  or(right: FormulaConditionValue<TColumnId, TScopeId>): FormulaCondition<TColumnId, TScopeId>;
  not(): FormulaCondition<TColumnId, TScopeId>;
  toExpr(): FormulaExpr<TColumnId, TScopeId>;
}

export interface FormulaScopeRef<TScopeId extends string = string> {
  kind: "scope-ref";
  scopeId: TScopeId;
}

export interface FormulaSafeDivOptions<
  TColumnId extends string = string,
  TScopeId extends string = string,
> {
  fallback?: FormulaValue<TColumnId, TScopeId>;
  when?:
    | FormulaConditionValue<TColumnId, TScopeId>
    | ((args: {
        numerator: FormulaOperand<TColumnId, TScopeId>;
        denominator: FormulaOperand<TColumnId, TScopeId>;
      }) => FormulaConditionValue<TColumnId, TScopeId>);
}

/**
 * A formula can only reference columns declared before it. When there are none, the accepted ids
 * would print as `never`; this says why instead.
 */
type FormulaColumnIdInput<TColumnId extends string, TId> = [TColumnId] extends [never]
  ? ErrorMessage<"No column is declared before this formula. A formula can only reference columns declared earlier in the chain: declare this column after the ones it uses (columns inside a .group() count only when its callback returns the builder, as in (g) => g.column(...))">
  : TId;
/** `boolean` for checkbox columns, so `.eq(true)` reads naturally; `unknown` otherwise. */
type FormulaRefValue<TId, TBooleanColumnId> = [TId] extends [never]
  ? unknown
  : TId extends TBooleanColumnId
    ? boolean
    : unknown;

export interface FormulaRefs<
  TColumnId extends string = string,
  TGroupId extends string = never,
  TDynamicId extends string = never,
  TBooleanColumnId extends TColumnId = never,
> {
  column<TId extends TColumnId>(
    columnId: FormulaColumnIdInput<TColumnId, TId>,
  ): FormulaOperand<TColumnId, TGroupId | TDynamicId, FormulaRefValue<TId, TBooleanColumnId>>;
  group(groupId: TGroupId): FormulaScopeRef<TGroupId>;
  dynamic(dynamicId: TDynamicId): FormulaScopeRef<TDynamicId>;
}

export interface FormulaColumnRefs<
  TColumnId extends string = string,
  TScopeId extends string = never,
  TBooleanColumnId extends TColumnId = never,
> {
  column<TId extends TColumnId>(
    columnId: FormulaColumnIdInput<TColumnId, TId>,
  ): FormulaOperand<TColumnId, TScopeId, FormulaRefValue<TId, TBooleanColumnId>>;
}

export interface FormulaFunctions<
  TColumnId extends string = string,
  TScopeId extends string = string,
> {
  literal(value: string | number | boolean): FormulaOperand<TColumnId, TScopeId>;
  safeDiv(
    numerator: FormulaValue<TColumnId, TScopeId>,
    denominator: FormulaValue<TColumnId, TScopeId>,
    fallback?: FormulaValue<TColumnId, TScopeId>,
  ): FormulaOperand<TColumnId, TScopeId>;
  safeDiv(
    numerator: FormulaValue<TColumnId, TScopeId>,
    denominator: FormulaValue<TColumnId, TScopeId>,
    options: FormulaSafeDivOptions<TColumnId, TScopeId>,
  ): FormulaOperand<TColumnId, TScopeId>;
  abs(value: FormulaValue<TColumnId, TScopeId>): FormulaOperand<TColumnId, TScopeId>;
  round(
    value: FormulaValue<TColumnId, TScopeId>,
    decimals?: number,
  ): FormulaOperand<TColumnId, TScopeId>;
  sum(value: FormulaScopeRef<TScopeId>): FormulaOperand<TColumnId, TScopeId>;
  sum(...values: FormulaValue<TColumnId, TScopeId>[]): FormulaOperand<TColumnId, TScopeId>;
  average(value: FormulaScopeRef<TScopeId>): FormulaOperand<TColumnId, TScopeId>;
  average(...values: FormulaValue<TColumnId, TScopeId>[]): FormulaOperand<TColumnId, TScopeId>;
  count(value: FormulaScopeRef<TScopeId>): FormulaOperand<TColumnId, TScopeId>;
  count(...values: FormulaValue<TColumnId, TScopeId>[]): FormulaOperand<TColumnId, TScopeId>;
  min(value: FormulaScopeRef<TScopeId>): FormulaOperand<TColumnId, TScopeId>;
  min(...values: FormulaValue<TColumnId, TScopeId>[]): FormulaOperand<TColumnId, TScopeId>;
  max(value: FormulaScopeRef<TScopeId>): FormulaOperand<TColumnId, TScopeId>;
  max(...values: FormulaValue<TColumnId, TScopeId>[]): FormulaOperand<TColumnId, TScopeId>;
  if(
    condition: FormulaConditionValue<TColumnId, TScopeId>,
    whenTrue: FormulaValue<TColumnId, TScopeId>,
    whenFalse: FormulaValue<TColumnId, TScopeId>,
  ): FormulaOperand<TColumnId, TScopeId>;
  and(
    ...conditions: FormulaConditionValue<TColumnId, TScopeId>[]
  ): FormulaCondition<TColumnId, TScopeId>;
  or(
    ...conditions: FormulaConditionValue<TColumnId, TScopeId>[]
  ): FormulaCondition<TColumnId, TScopeId>;
  not(condition: FormulaConditionValue<TColumnId, TScopeId>): FormulaCondition<TColumnId, TScopeId>;
  /** `COUNTA`: non-empty cells of a column group or dynamic block, or non-empty values. */
  countA(value: FormulaScopeRef<TScopeId>): FormulaOperand<TColumnId, TScopeId>;
  countA(...values: FormulaValue<TColumnId, TScopeId>[]): FormulaOperand<TColumnId, TScopeId>;

  /** `IFERROR(value, fallback)`: `fallback` when `value` is any Excel error. */
  ifError(
    value: FormulaValue<TColumnId, TScopeId>,
    fallback: FormulaValue<TColumnId, TScopeId>,
  ): FormulaOperand<TColumnId, TScopeId>;
  /** `IFNA(value, fallback)`: `fallback` only for `#N/A`. Written `_xlfn.IFNA` (Excel 2013+). */
  ifNa(
    value: FormulaValue<TColumnId, TScopeId>,
    fallback: FormulaValue<TColumnId, TScopeId>,
  ): FormulaOperand<TColumnId, TScopeId>;
  /** `ISBLANK(value)`: true for an empty cell, false for empty text or a formula. */
  isBlank(value: FormulaValue<TColumnId, TScopeId>): FormulaCondition<TColumnId, TScopeId>;

  /** `ROUNDUP(value, decimals)`: away from zero. `decimals` defaults to 0. */
  roundUp(
    value: FormulaValue<TColumnId, TScopeId>,
    decimals?: FormulaValue<TColumnId, TScopeId>,
  ): FormulaOperand<TColumnId, TScopeId>;
  /** `ROUNDDOWN(value, decimals)`: toward zero. `decimals` defaults to 0. */
  roundDown(
    value: FormulaValue<TColumnId, TScopeId>,
    decimals?: FormulaValue<TColumnId, TScopeId>,
  ): FormulaOperand<TColumnId, TScopeId>;
  /** `INT(value)`: rounds down to the integer below (`INT(-1.5)` is -2). */
  int(value: FormulaValue<TColumnId, TScopeId>): FormulaOperand<TColumnId, TScopeId>;
  /** `MOD(number, divisor)`: remainder with the sign of the divisor. */
  mod(
    number: FormulaValue<TColumnId, TScopeId>,
    divisor: FormulaValue<TColumnId, TScopeId>,
  ): FormulaOperand<TColumnId, TScopeId>;
  /** `POWER(base, exponent)`. */
  power(
    base: FormulaValue<TColumnId, TScopeId>,
    exponent: FormulaValue<TColumnId, TScopeId>,
  ): FormulaOperand<TColumnId, TScopeId>;
  /** `SQRT(value)`. */
  sqrt(value: FormulaValue<TColumnId, TScopeId>): FormulaOperand<TColumnId, TScopeId>;

  /** `CONCATENATE(...)`: joins values as text. Works in every Excel version. */
  concat(
    first: FormulaValue<TColumnId, TScopeId>,
    ...rest: FormulaValue<TColumnId, TScopeId>[]
  ): FormulaOperand<TColumnId, TScopeId>;
  /** `TEXT(value, format)`: formats a number or date with an Excel number format such as `"0.00"`. */
  text(
    value: FormulaValue<TColumnId, TScopeId>,
    format: FormulaValue<TColumnId, TScopeId>,
  ): FormulaOperand<TColumnId, TScopeId>;
  /** `LEFT(text, count)`: first characters. `count` defaults to 1. */
  left(
    text: FormulaValue<TColumnId, TScopeId>,
    count?: FormulaValue<TColumnId, TScopeId>,
  ): FormulaOperand<TColumnId, TScopeId>;
  /** `RIGHT(text, count)`: last characters. `count` defaults to 1. */
  right(
    text: FormulaValue<TColumnId, TScopeId>,
    count?: FormulaValue<TColumnId, TScopeId>,
  ): FormulaOperand<TColumnId, TScopeId>;
  /** `LEN(text)`: number of characters. */
  len(text: FormulaValue<TColumnId, TScopeId>): FormulaOperand<TColumnId, TScopeId>;
  /** `UPPER(text)`. */
  upper(text: FormulaValue<TColumnId, TScopeId>): FormulaOperand<TColumnId, TScopeId>;
  /** `LOWER(text)`. */
  lower(text: FormulaValue<TColumnId, TScopeId>): FormulaOperand<TColumnId, TScopeId>;
  /** `TRIM(text)`: removes outer spaces and repeated inner spaces. */
  trim(text: FormulaValue<TColumnId, TScopeId>): FormulaOperand<TColumnId, TScopeId>;

  /** `DATE(year, month, day)`: a date serial number. Give the cell a date `format` to show it. */
  date(
    year: FormulaValue<TColumnId, TScopeId>,
    month: FormulaValue<TColumnId, TScopeId>,
    day: FormulaValue<TColumnId, TScopeId>,
  ): FormulaOperand<TColumnId, TScopeId>;
  /** `YEAR(date)`. */
  year(date: FormulaValue<TColumnId, TScopeId>): FormulaOperand<TColumnId, TScopeId>;
  /** `MONTH(date)`: 1 to 12. */
  month(date: FormulaValue<TColumnId, TScopeId>): FormulaOperand<TColumnId, TScopeId>;
  /** `DAY(date)`: 1 to 31. */
  day(date: FormulaValue<TColumnId, TScopeId>): FormulaOperand<TColumnId, TScopeId>;
  /** `EOMONTH(date, months)`: last day of the month `months` after `date` (0 for the same month). */
  eoMonth(
    date: FormulaValue<TColumnId, TScopeId>,
    months: FormulaValue<TColumnId, TScopeId>,
  ): FormulaOperand<TColumnId, TScopeId>;
  /** `TODAY()`. Volatile: Excel recomputes it on open, so no value is cached. */
  today(): FormulaOperand<TColumnId, TScopeId>;
  /** `NOW()`. Volatile: Excel recomputes it on open, so no value is cached. */
  now(): FormulaOperand<TColumnId, TScopeId>;

  /**
   * Any Excel function by name, for the ones `fx` has no helper for. Column references in `args`
   * stay checked; ranges come from `row.series(...)` or `column.cells()`. Functions added after
   * Excel 2007 (`STDEV.S`, `XLOOKUP`, `TEXTJOIN`, …) get the `_xlfn.` prefix Excel needs in the
   * file; for one typed-xlsx does not know, pass the prefixed name (`"_xlfn.NEWFUNC"`). Functions
   * that spill an array (`FILTER`, `SORT`, `UNIQUE`, …) are refused. The result is usable as a
   * value or a condition, and Excel computes it: no value is cached.
   */
  call<const TName extends string>(
    name: FormulaCallName<TName>,
    ...args: FormulaCallArg<TColumnId, TScopeId>[]
  ): FormulaOperand<TColumnId, TScopeId> & FormulaCondition<TColumnId, TScopeId>;
}

/** An argument of `fx.call`: a value, a condition, or a range. */
export type FormulaCallArg<TColumnId extends string = string, TScopeId extends string = string> =
  | FormulaValue<TColumnId, TScopeId>
  | FormulaCondition<TColumnId, TScopeId>
  | FormulaRange<TColumnId>;

/** Checks an `fx.call` name: upper-case, and not a spilling array function. */
export type FormulaCallName<TName extends string> = string extends TName
  ? TName
  : CheckCallName<TName, TName extends `_xlfn.${infer TBare}` ? TBare : TName>;

type CheckCallName<TName extends string, TBare extends string> =
  TBare extends Uppercase<TBare>
    ? TBare extends DynamicArrayFunctionName
      ? ErrorMessage<`${TBare} returns a spilling array, which typed-xlsx does not write. Use a function that returns one value`>
      : TName
    : ErrorMessage<`Excel function names are upper-case: write ${TName extends `_xlfn.${string}` ? "_xlfn." : ""}${Uppercase<TBare>}`>;

/**
 * `row` where there are no ranges: excel-table formula columns (a table formula sees one row),
 * conditional styles and data validation. `row.series(...)` is a type error there.
 */
export interface FormulaScalarRowContext<
  TColumnId extends string,
  TScopeId extends string = never,
> extends Omit<FormulaRowContext<TColumnId, TScopeId>, "series"> {
  series(
    columnId: ErrorMessage<"row.series(...) is only available in report-mode formula columns: excel-table formulas, conditional styles and data validation read one row">,
  ): FormulaSeriesContext<TColumnId, TScopeId>;
}

export interface FormulaRowContext<TColumnId extends string, TScopeId extends string = never> {
  series(columnId: TColumnId): FormulaSeriesContext<TColumnId, TScopeId>;
  if(
    condition: FormulaConditionValue<TColumnId, TScopeId>,
    whenTrue: FormulaValue<TColumnId, TScopeId>,
    whenFalse: FormulaValue<TColumnId, TScopeId>,
  ): FormulaOperand<TColumnId, TScopeId>;
}

export type FormulaValue<TColumnId extends string = string, TScopeId extends string = string> =
  | string
  | number
  | boolean
  | FormulaExpr<TColumnId, TScopeId>
  | FormulaOperand<TColumnId, TScopeId, any>;

type FormulaLiteralFor<TValue> = unknown extends TValue
  ? string | number | boolean
  : Extract<NonNullable<TValue>, string | number | boolean> extends infer TLiteral
    ? [TLiteral] extends [never]
      ? string | number | boolean
      : TLiteral
    : string | number | boolean;

type FormulaComparisonValue<TColumnId extends string, TScopeId extends string, TValue> =
  | FormulaLiteralFor<TValue>
  | FormulaExpr<TColumnId, TScopeId>
  | FormulaOperand<TColumnId, TScopeId, any>;

type FormulaOrderedComparisonValue<TColumnId extends string, TScopeId extends string, TValue> =
  | Exclude<FormulaLiteralFor<TValue>, boolean>
  | FormulaExpr<TColumnId, TScopeId>
  | FormulaOperand<TColumnId, TScopeId, any>;

export type FormulaConditionValue<
  TColumnId extends string = string,
  TScopeId extends string = string,
> = FormulaExpr<TColumnId, TScopeId> | FormulaCondition<TColumnId, TScopeId>;

export function wrapExpr<TColumnId extends string, TScopeId extends string>(
  expr: FormulaExpr<TColumnId, TScopeId>,
): FormulaOperand<TColumnId, TScopeId> {
  return {
    add(right) {
      return wrapExpr(binary(expr, "+", toExpr(right)));
    },
    sub(right) {
      return wrapExpr(binary(expr, "-", toExpr(right)));
    },
    mul(right) {
      return wrapExpr(binary(expr, "*", toExpr(right)));
    },
    div(right) {
      return wrapExpr(binary(expr, "/", toExpr(right)));
    },
    abs() {
      return wrapExpr(func("ABS", [expr]));
    },
    round(decimals = 0) {
      return wrapExpr(func("ROUND", [expr, literal(decimals)]));
    },
    eq(right) {
      return wrapCondition(binary(expr, "=", toExpr(right)));
    },
    neq(right) {
      return wrapCondition(binary(expr, "<>", toExpr(right)));
    },
    gt(right) {
      return wrapCondition(binary(expr, ">", toExpr(right)));
    },
    gte(right) {
      return wrapCondition(binary(expr, ">=", toExpr(right)));
    },
    lt(right) {
      return wrapCondition(binary(expr, "<", toExpr(right)));
    },
    lte(right) {
      return wrapCondition(binary(expr, "<=", toExpr(right)));
    },
    toExpr() {
      return expr;
    },
  };
}

function wrapCondition<TColumnId extends string, TScopeId extends string>(
  expr: FormulaExpr<TColumnId, TScopeId>,
): FormulaCondition<TColumnId, TScopeId> {
  return {
    and(right) {
      return wrapCondition(func("AND", [expr, toConditionExpr(right)]));
    },
    or(right) {
      return wrapCondition(func("OR", [expr, toConditionExpr(right)]));
    },
    not() {
      return wrapCondition(func("NOT", [expr]));
    },
    toExpr() {
      return expr;
    },
  };
}

function wrapSeries<TColumnId extends string, TScopeId extends string>(
  columnId: TColumnId,
): FormulaSeriesContext<TColumnId, TScopeId> {
  const target: FormulaSeriesExpr<TColumnId> = { kind: "series", columnId };

  return {
    [FORMULA_RANGE]: target,
    sum() {
      return wrapExpr({ kind: "collection-aggregate", aggregate: "SUM", target });
    },
    average() {
      return wrapExpr({ kind: "collection-aggregate", aggregate: "AVERAGE", target });
    },
    min() {
      return wrapExpr({ kind: "collection-aggregate", aggregate: "MIN", target });
    },
    max() {
      return wrapExpr({ kind: "collection-aggregate", aggregate: "MAX", target });
    },
    count() {
      return wrapExpr({ kind: "collection-aggregate", aggregate: "COUNT", target });
    },
    ...createRangeFunctions<FormulaOperand<TColumnId, TScopeId>, TColumnId, TScopeId>(
      target,
      wrapExpr,
    ),
  };
}

/**
 * The range methods (`countIf`, …) over `target`, for `row.series(...)` and summary `cells()`.
 * `wrap` turns the built expression into what the context returns.
 */
export function createRangeFunctions<TResult, TColumnId extends string, TScopeId extends string>(
  target: FormulaSeriesExpr<TColumnId> | FormulaTableRangeExpr,
  wrap: (expr: FormulaExpr<TColumnId, TScopeId>) => TResult,
): FormulaRangeFunctions<TResult, FormulaValue<TColumnId, TScopeId>> {
  return {
    countA() {
      return wrap(func("COUNTA", [target]));
    },
    countBlank() {
      return wrap(func("COUNTBLANK", [target]));
    },
    countIf(criteria) {
      return wrap(func("COUNTIF", [target, toExpr(criteria)]));
    },
    sumIf(criteria) {
      return wrap(func("SUMIF", [target, toExpr(criteria)]));
    },
    averageIf(criteria) {
      return wrap(func("AVERAGEIF", [target, toExpr(criteria)]));
    },
  };
}

/** Marks `target` as a range that `fx.call` accepts. */
export function withFormulaRange<TContext extends object, TColumnId extends string>(
  context: TContext,
  target: FormulaSeriesExpr<TColumnId> | FormulaTableRangeExpr,
): TContext & FormulaRange<TColumnId> {
  return Object.assign(context, { [FORMULA_RANGE]: target });
}

function isFormulaRange<TColumnId extends string>(
  value: unknown,
): value is FormulaRange<TColumnId> {
  return typeof value === "object" && value !== null && FORMULA_RANGE in value;
}

function wrapCall<TColumnId extends string, TScopeId extends string>(
  expr: FormulaExpr<TColumnId, TScopeId>,
): FormulaOperand<TColumnId, TScopeId> & FormulaCondition<TColumnId, TScopeId> {
  const condition = wrapCondition(expr);
  return { ...wrapExpr(expr), and: condition.and, or: condition.or, not: condition.not };
}

function toCallArgExpr<TColumnId extends string, TScopeId extends string>(
  value: FormulaCallArg<TColumnId, TScopeId>,
): FormulaExpr<TColumnId, TScopeId> {
  if (isFormulaRange<TColumnId>(value)) {
    return value[FORMULA_RANGE];
  }

  return toExpr(value as FormulaValue<TColumnId, TScopeId>);
}

function createScopeAggregateExpr<TScopeId extends string>(
  aggregate: FormulaScopeAggregateExpr<TScopeId>["aggregate"],
  scopeId: TScopeId,
): FormulaScopeAggregateExpr<TScopeId> {
  return {
    aggregate,
    kind: "scope-aggregate",
    scopeId,
  };
}

function isScopeRef<TScopeId extends string>(value: unknown): value is FormulaScopeRef<TScopeId> {
  return (
    typeof value === "object" && value !== null && "kind" in value && value.kind === "scope-ref"
  );
}

function isSafeDivOptions<TColumnId extends string, TScopeId extends string>(
  value: unknown,
): value is FormulaSafeDivOptions<TColumnId, TScopeId> {
  // Operands (`refs.column("c")`, `a.mul(2)`) and raw expressions are objects too: they carry
  // `toExpr` or `kind`, which an options object never has.
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    !("toExpr" in value) &&
    !("kind" in value)
  );
}

function createFormulaFunctions<
  TColumnId extends string,
  TScopeId extends string,
>(): FormulaFunctions<TColumnId, TScopeId> {
  const aggregateFromArgs = (
    aggregate: FormulaScopeAggregateExpr<TScopeId>["aggregate"],
    first: FormulaScopeRef<TScopeId> | FormulaValue<TColumnId, TScopeId>,
    rest: FormulaValue<TColumnId, TScopeId>[],
  ) => {
    if (isScopeRef(first) && rest.length === 0) {
      return wrapExpr<TColumnId, TScopeId>(createScopeAggregateExpr(aggregate, first.scopeId));
    }

    const values = [first as FormulaValue<TColumnId, TScopeId>, ...rest];
    return wrapExpr<TColumnId, TScopeId>(func(aggregate, values.map(toExpr)));
  };
  const call = (name: FormulaFunctionName, ...args: FormulaValue<TColumnId, TScopeId>[]) =>
    wrapExpr<TColumnId, TScopeId>(func(name, args.map(toExpr)));

  return {
    literal(value) {
      return wrapExpr(literal(value));
    },
    safeDiv(numerator, denominator, fallbackOrOptions = 0) {
      const numeratorExpr = toExpr(numerator);
      const denominatorExpr = toExpr(denominator);
      const numeratorOperand = wrapExpr(numeratorExpr);
      const denominatorOperand = wrapExpr(denominatorExpr);
      const fallback = isSafeDivOptions<TColumnId, TScopeId>(fallbackOrOptions)
        ? (fallbackOrOptions.fallback ?? 0)
        : fallbackOrOptions;
      const when = isSafeDivOptions<TColumnId, TScopeId>(fallbackOrOptions)
        ? typeof fallbackOrOptions.when === "function"
          ? fallbackOrOptions.when({
              numerator: numeratorOperand,
              denominator: denominatorOperand,
            })
          : (fallbackOrOptions.when ?? binary(denominatorExpr, "<>", literal(0)))
        : binary(denominatorExpr, "<>", literal(0));

      return wrapExpr(
        func("IF", [
          toConditionExpr(when),
          binary(numeratorExpr, "/", denominatorExpr),
          toExpr(fallback),
        ]),
      );
    },
    abs(value) {
      return wrapExpr(func("ABS", [toExpr(value)]));
    },
    round(value, decimals = 0) {
      return wrapExpr(func("ROUND", [toExpr(value), literal(decimals)]));
    },
    sum(first, ...rest) {
      return aggregateFromArgs("SUM", first, rest);
    },
    average(first, ...rest) {
      return aggregateFromArgs("AVERAGE", first, rest);
    },
    count(first, ...rest) {
      return aggregateFromArgs("COUNT", first, rest);
    },
    min(first, ...rest) {
      return aggregateFromArgs("MIN", first, rest);
    },
    max(first, ...rest) {
      return aggregateFromArgs("MAX", first, rest);
    },
    if(condition, whenTrue, whenFalse) {
      return wrapExpr(
        func("IF", [toConditionExpr(condition), toExpr(whenTrue), toExpr(whenFalse)]),
      );
    },
    and(...conditions) {
      return wrapCondition(func("AND", conditions.map(toConditionExpr)));
    },
    or(...conditions) {
      return wrapCondition(func("OR", conditions.map(toConditionExpr)));
    },
    not(condition) {
      return wrapCondition(func("NOT", [toConditionExpr(condition)]));
    },
    countA(first, ...rest) {
      return aggregateFromArgs("COUNTA", first, rest);
    },
    ifError(value, fallback) {
      return call("IFERROR", value, fallback);
    },
    ifNa(value, fallback) {
      return call("_xlfn.IFNA", value, fallback);
    },
    isBlank(value) {
      return wrapCondition(func("ISBLANK", [toExpr(value)]));
    },
    roundUp(value, decimals = 0) {
      return call("ROUNDUP", value, decimals);
    },
    roundDown(value, decimals = 0) {
      return call("ROUNDDOWN", value, decimals);
    },
    int(value) {
      return call("INT", value);
    },
    mod(number, divisor) {
      return call("MOD", number, divisor);
    },
    power(base, exponent) {
      return call("POWER", base, exponent);
    },
    sqrt(value) {
      return call("SQRT", value);
    },
    concat(first, ...rest) {
      return call("CONCATENATE", first, ...rest);
    },
    text(value, format) {
      return call("TEXT", value, format);
    },
    left(text, count = 1) {
      return call("LEFT", text, count);
    },
    right(text, count = 1) {
      return call("RIGHT", text, count);
    },
    len(text) {
      return call("LEN", text);
    },
    upper(text) {
      return call("UPPER", text);
    },
    lower(text) {
      return call("LOWER", text);
    },
    trim(text) {
      return call("TRIM", text);
    },
    date(year, month, day) {
      return call("DATE", year, month, day);
    },
    year(date) {
      return call("YEAR", date);
    },
    month(date) {
      return call("MONTH", date);
    },
    day(date) {
      return call("DAY", date);
    },
    eoMonth(date, months) {
      return call("EOMONTH", date, months);
    },
    today() {
      return call("TODAY");
    },
    now() {
      return call("NOW");
    },
    call(name, ...args) {
      return wrapCall(func(resolveCallFunctionName(name), args.map(toCallArgExpr)));
    },
  };
}

export function createFormulaRowContext<
  TColumnId extends string,
  TScopeId extends string,
>(): FormulaRowContext<TColumnId, TScopeId> {
  const fx = createFormulaFunctions<TColumnId, TScopeId>();

  return {
    series(columnId) {
      return wrapSeries(columnId);
    },
    if(condition, whenTrue, whenFalse) {
      return fx.if(condition, whenTrue, whenFalse);
    },
  };
}

export function createFormulaColumnRefs<
  TColumnId extends string,
  TScopeId extends string,
  TBooleanColumnId extends TColumnId = never,
>(): FormulaColumnRefs<TColumnId, TScopeId, TBooleanColumnId> {
  return {
    column<TId extends TColumnId>(columnId: FormulaColumnIdInput<TColumnId, TId>) {
      return wrapExpr<TColumnId, TScopeId>({
        kind: "ref",
        columnId: columnId as TColumnId,
      }) as FormulaOperand<TColumnId, TScopeId, FormulaRefValue<TId, TBooleanColumnId>>;
    },
  };
}

export function createFormulaRefs<
  TColumnId extends string,
  TGroupId extends string,
  TDynamicId extends string,
  TBooleanColumnId extends TColumnId = never,
>(): FormulaRefs<TColumnId, TGroupId, TDynamicId, TBooleanColumnId> {
  return {
    column<TId extends TColumnId>(columnId: FormulaColumnIdInput<TColumnId, TId>) {
      return wrapExpr<TColumnId, TGroupId | TDynamicId>({
        kind: "ref",
        columnId: columnId as TColumnId,
      }) as FormulaOperand<
        TColumnId,
        TGroupId | TDynamicId,
        FormulaRefValue<TId, TBooleanColumnId>
      >;
    },
    group(groupId) {
      return { kind: "scope-ref", scopeId: groupId };
    },
    dynamic(dynamicId) {
      return { kind: "scope-ref", scopeId: dynamicId };
    },
  };
}

export function createFormulaFunctionsContext<
  TColumnId extends string,
  TScopeId extends string,
>(): FormulaFunctions<TColumnId, TScopeId> {
  return createFormulaFunctions<TColumnId, TScopeId>();
}

export function toExpr<TColumnId extends string, TScopeId extends string>(
  value: FormulaValue<TColumnId, TScopeId>,
): FormulaExpr<TColumnId, TScopeId> {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return literal(value);
  }

  if (typeof value === "object" && value !== null && "toExpr" in value) {
    return value.toExpr();
  }

  return value;
}

export function binary<TColumnId extends string, TScopeId extends string>(
  left: FormulaExpr<TColumnId, TScopeId>,
  op: FormulaBinaryExpr<TColumnId, TScopeId>["op"],
  right: FormulaExpr<TColumnId, TScopeId>,
): FormulaExpr<TColumnId, TScopeId> {
  return {
    kind: "binary",
    op,
    left,
    right,
  };
}

export function func<TColumnId extends string, TScopeId extends string>(
  name: string,
  args: FormulaExpr<TColumnId, TScopeId>[],
): FormulaExpr<TColumnId, TScopeId> {
  return {
    kind: "function",
    name,
    args,
  };
}

export function literal(value: string | number | boolean): FormulaLiteralExpr {
  return {
    kind: "literal",
    value,
  };
}

function toConditionExpr<TColumnId extends string, TScopeId extends string>(
  value: FormulaConditionValue<TColumnId, TScopeId>,
): FormulaExpr<TColumnId, TScopeId> {
  if (typeof value === "object" && value !== null && "toExpr" in value) {
    return value.toExpr();
  }

  return value;
}
