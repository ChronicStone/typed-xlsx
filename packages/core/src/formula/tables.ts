import type { ErrorMessage } from "../core/type-errors";
import {
  createRangeFunctions,
  func,
  literal,
  toExpr,
  withFormulaRange,
  wrapExpr,
  type FormulaExpr,
  type FormulaOperand,
  type FormulaRange,
  type FormulaTableRangeExpr,
  type FormulaValue,
} from "./expr";

/**
 * The tables a schema reads, as declared with `.uses()`: each name mapped to the value type of
 * each column of that table (`{ rates: { code: string; rate: number } }`).
 */
export type FormulaTablesShape = Record<string, Record<string, unknown>>;

/** A schema that declared no table with `.uses()`. */
export type NoFormulaTables = Record<never, never>;

type Present<T> = Exclude<T, null | undefined>;

/** `unknown` (no column type) passes, so a schema with untyped columns is not locked out. */
type IsNumber<TValue> = unknown extends TValue
  ? true
  : [Present<TValue>] extends [never]
    ? false
    : [Present<TValue>] extends [number]
      ? true
      : false;

type IsNumberOrDate<TValue> = unknown extends TValue
  ? true
  : [Present<TValue>] extends [never]
    ? false
    : [Present<TValue>] extends [number | Date]
      ? true
      : false;

/** A union of ids: what TypeScript infers when the id given is not a column (a typo). */
type IsUnion<T, TAll = T> = T extends unknown ? ([TAll] extends [T] ? false : true) : never;

/**
 * The `this` of a numeric-only method: a message naming the column when it does not hold numbers,
 * so a call such as `tables.rates.column("code").sum()` reports it. After a typo in the id, the
 * id is reported alone: the method checks nothing more.
 */
type NumericThis<TValue, TId extends string, TMethod extends string> =
  true extends IsUnion<TId>
    ? unknown
    : IsNumber<TValue> extends true
      ? unknown
      : ErrorMessage<`'${TId}' is not a number column, so ${TMethod}() can't add it up. Use countA() or countIf() on it, or ${TMethod}() on a number column`>;

type OrderedThis<TValue, TId extends string, TMethod extends string> =
  true extends IsUnion<TId>
    ? unknown
    : IsNumberOrDate<TValue> extends true
      ? unknown
      : ErrorMessage<`'${TId}' holds neither numbers nor dates, so ${TMethod}() has nothing to compare. Use countA() or countIf() on it`>;

/**
 * The `this` of `count()`: Excel's COUNT counts only numbers and dates, so on a column that holds
 * neither (text, booleans, or a mix such as `string | number`) it shows 0, or a wrong figure.
 */
type CountThis<TValue, TId extends string> =
  true extends IsUnion<TId>
    ? unknown
    : IsNumberOrDate<TValue> extends true
      ? unknown
      : [Extract<Present<TValue>, number | Date>] extends [never]
        ? ErrorMessage<`'${TId}' holds no numbers or dates, so count() is always 0. Use countA() to count rows, or countIf()`>
        : ErrorMessage<`'${TId}' can also hold text or booleans, which count() skips. Use countA() to count rows, or countIf()`>;

/** `{ where, is }`: the rows of the table whose `where` column equals `is`. */
export interface FormulaTableMatch<
  TColumns,
  TColumnId extends string = string,
  TScopeId extends string = string,
> {
  /** The column of the other table to match on. */
  where: keyof TColumns & string;
  /** The value to find in it, usually a column of this table: `refs.column("customerId")`. */
  is: FormulaValue<TColumnId, TScopeId>;
}

/**
 * One column of a table read with `.uses()`. Each method is an Excel function over the column's
 * data rows: `SUM(Rates[Rate])` for a native Excel table, `SUM('Rates'!$B$2:$B$9)` for a report
 * table. It is also a range for `fx.call(...)`.
 */
export interface FormulaTableColumn<
  TColumns,
  TId extends string,
  TColumnId extends string = string,
  TScopeId extends string = string,
> extends FormulaRange<TColumnId> {
  /** `SUM(column)`. Number columns only. */
  sum(
    this: NumericThis<TColumns[TId & keyof TColumns], TId, "sum">,
  ): FormulaOperand<TColumnId, TScopeId, number>;
  /** `AVERAGE(column)`: `#DIV/0!` when the column holds no number. Number columns only. */
  average(
    this: NumericThis<TColumns[TId & keyof TColumns], TId, "average">,
  ): FormulaOperand<TColumnId, TScopeId, number>;
  /** `MIN(column)`. Number and date columns only. */
  min(
    this: OrderedThis<TColumns[TId & keyof TColumns], TId, "min">,
  ): FormulaOperand<TColumnId, TScopeId, number>;
  /** `MAX(column)`. Number and date columns only. */
  max(
    this: OrderedThis<TColumns[TId & keyof TColumns], TId, "max">,
  ): FormulaOperand<TColumnId, TScopeId, number>;
  /**
   * `COUNT(column)`: cells that hold a number or a date. Number and date columns only: on other
   * columns COUNT is 0, so use `countA()` to count rows.
   */
  count(
    this: CountThis<TColumns[TId & keyof TColumns], TId>,
  ): FormulaOperand<TColumnId, TScopeId, number>;
  /** `COUNTA(column)`: cells that are not empty. */
  countA(): FormulaOperand<TColumnId, TScopeId, number>;
  /** `COUNTBLANK(column)`: empty cells, and cells holding empty text. */
  countBlank(): FormulaOperand<TColumnId, TScopeId, number>;
  /**
   * `COUNTIF(column, criteria)`. `criteria` follows Excel: a value to match (`"paid"`, `0`, a
   * column of this table) or a text with a comparison (`">0"`).
   */
  countIf(criteria: FormulaValue<TColumnId, TScopeId>): FormulaOperand<TColumnId, TScopeId, number>;
  /**
   * The sum of the cells that match. `sumIf(criteria)` is `SUMIF(column, criteria)`;
   * `sumIf({ where, is })` sums this column on the rows whose `where` column equals `is`:
   * `SUMIF(where, is, column)`. Number columns only.
   */
  sumIf(
    this: NumericThis<TColumns[TId & keyof TColumns], TId, "sumIf">,
    criteria: FormulaValue<TColumnId, TScopeId> | FormulaTableMatch<TColumns, TColumnId, TScopeId>,
  ): FormulaOperand<TColumnId, TScopeId, number>;
  /**
   * The average of the cells that match, like `sumIf`: `AVERAGEIF(column, criteria)` or
   * `AVERAGEIF(where, is, column)`. `#DIV/0!` when no row matches. Number columns only.
   */
  averageIf(
    this: NumericThis<TColumns[TId & keyof TColumns], TId, "averageIf">,
    criteria: FormulaValue<TColumnId, TScopeId> | FormulaTableMatch<TColumns, TColumnId, TScopeId>,
  ): FormulaOperand<TColumnId, TScopeId, number>;
}

export interface FormulaTableLookupOptions<
  TColumns,
  TWhere extends string,
  TTake extends string,
  TColumnId extends string = string,
  TScopeId extends string = string,
> {
  /** The column of the other table to search. */
  where: TWhere & keyof TColumns;
  /** The value to find, usually a column of this table: `refs.column("currency")`. */
  is: FormulaValue<TColumnId, TScopeId>;
  /** The column of the other table whose value is returned. */
  take: TTake & keyof TColumns;
  /**
   * The result when no row matches. Without it the cell shows `#N/A`, as Excel does. Written
   * with `IFNA` (Excel 2013 and later), so other errors still show.
   */
  fallback?: FormulaValue<TColumnId, TScopeId>;
}

/** A table read with `.uses()`, as `tables.<name>` in formulas and validation rules. */
export interface FormulaTable<
  TColumns,
  TColumnId extends string = string,
  TScopeId extends string = string,
> {
  /** One column of the table, for an aggregate, a conditional count or sum, or a range. */
  column<const TId extends keyof TColumns & string>(
    columnId: TId,
  ): FormulaTableColumn<TColumns, TId, TColumnId, TScopeId>;
  /**
   * The `take` value of the first row whose `where` column equals `is`, as
   * `INDEX(take, MATCH(is, where, 0))`. Text matches ignore case, like Excel. With duplicate keys
   * the first row wins. No match is `#N/A`, or `fallback` when given.
   *
   * @example
   * tables.rates.lookup({ where: "code", is: refs.column("currency"), take: "rate" })
   */
  lookup<const TWhere extends keyof TColumns & string, const TTake extends keyof TColumns & string>(
    options: FormulaTableLookupOptions<TColumns, TWhere, TTake, TColumnId, TScopeId>,
  ): FormulaOperand<TColumnId, TScopeId, TColumns[TTake]>;
  /**
   * The summary cell of a column: its summary row `index` (default 0, the first) in a report
   * table, its totals row in a native Excel table. The bound table must have that cell, or
   * building the file throws.
   */
  summary<const TId extends keyof TColumns & string>(
    columnId: TId,
    index?: number,
  ): FormulaOperand<TColumnId, TScopeId, TColumns[TId]>;
}

/** Shown on `tables` when the schema declared none, so `tables.rates` explains what to do. */
export interface FormulaNoTables {
  readonly "✗ this schema reads no other table: declare them with .uses({ name: schema }) before its columns": never;
}

/** `tables` in a formula or validation callback. */
export type FormulaTables<
  TTables,
  TColumnId extends string = string,
  TScopeId extends string = string,
> = [keyof TTables] extends [never]
  ? FormulaNoTables
  : { readonly [TName in keyof TTables]: FormulaTable<TTables[TName], TColumnId, TScopeId> };

function isMatch(value: unknown): value is { where: string; is: FormulaValue<string, string> } {
  return (
    typeof value === "object" &&
    value !== null &&
    "where" in value &&
    "is" in value &&
    !("toExpr" in value) &&
    !("kind" in value)
  );
}

function tableRange(table: string, columnId: string, summary?: number): FormulaTableRangeExpr {
  return summary === undefined
    ? { kind: "table-range", table, columnId }
    : { kind: "table-range", table, columnId, summary };
}

function createTableColumn(table: string, columnId: string): FormulaTableColumn<any, string> {
  const range = tableRange(table, columnId);
  const aggregate = (name: string) => wrapExpr<string, string>(func(name, [range]));
  const conditional = (name: "SUMIF" | "AVERAGEIF", criteria: unknown) =>
    isMatch(criteria)
      ? wrapExpr<string, string>(
          func(name, [tableRange(table, criteria.where), toExpr(criteria.is), range]),
        )
      : wrapExpr<string, string>(
          func(name, [range, toExpr(criteria as FormulaValue<string, string>)]),
        );

  return withFormulaRange(
    {
      sum: () => aggregate("SUM"),
      average: () => aggregate("AVERAGE"),
      min: () => aggregate("MIN"),
      max: () => aggregate("MAX"),
      count: () => aggregate("COUNT"),
      ...createRangeFunctions<FormulaOperand<string, string>, string, string>(range, wrapExpr),
      sumIf: (criteria: unknown) => conditional("SUMIF", criteria),
      averageIf: (criteria: unknown) => conditional("AVERAGEIF", criteria),
    },
    range,
  ) as unknown as FormulaTableColumn<any, string>;
}

export function createTable(table: string): FormulaTable<any> {
  return {
    column: (columnId: string) => createTableColumn(table, columnId),
    lookup(options: {
      where: string;
      is: FormulaValue<string, string>;
      take: string;
      fallback?: FormulaValue<string, string>;
    }) {
      const found = func<string, string>("INDEX", [
        tableRange(table, options.take),
        func("MATCH", [toExpr(options.is), tableRange(table, options.where), literal(0)]),
      ]);
      return wrapExpr(
        options.fallback === undefined
          ? found
          : func("_xlfn.IFNA", [found, toExpr(options.fallback)]),
      );
    },
    summary(columnId: string, index = 0) {
      if (!Number.isInteger(index) || index < 0) {
        throw new Error(
          `tables: summary("${columnId}", ${index}) needs a summary row index: 0 for the first.`,
        );
      }
      return wrapExpr<string, string>(tableRange(table, columnId, index));
    },
  } as FormulaTable<any>;
}

/**
 * `tables` for a callback. Any name gives a table: names the schema did not declare, or that the
 * workbook did not bind, are reported when the formula is written, naming the column.
 */
export function createFormulaTables(): FormulaTables<FormulaTablesShape> {
  const cache = new Map<string, FormulaTable<any>>();
  return new Proxy({} as FormulaTables<FormulaTablesShape>, {
    get(_target, name) {
      if (typeof name !== "string") return undefined;
      let table = cache.get(name);
      if (!table) {
        table = createTable(name);
        cache.set(name, table);
      }
      return table;
    },
  });
}

/** Whether `expr` reads a table bound with `.uses()`. */
export function formulaReadsTables(expr: FormulaExpr<string, string>): boolean {
  switch (expr.kind) {
    case "table-range":
      return true;
    case "function":
      return expr.args.some(formulaReadsTables);
    case "binary":
      return formulaReadsTables(expr.left) || formulaReadsTables(expr.right);
    default:
      return false;
  }
}

/** Every table column `expr` reads, for checks and for what a streamed table must keep. */
export function collectTableRanges(
  expr: FormulaExpr<string, string>,
  into: FormulaTableRangeExpr[] = [],
): FormulaTableRangeExpr[] {
  switch (expr.kind) {
    case "table-range":
      into.push(expr);
      break;
    case "function":
      for (const arg of expr.args) collectTableRanges(arg, into);
      break;
    case "binary":
      collectTableRanges(expr.left, into);
      collectTableRanges(expr.right, into);
      break;
    default:
      break;
  }
  return into;
}
