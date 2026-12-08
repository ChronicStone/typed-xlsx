import type { FormulaCell } from "../cell-data";
import type {
  FormulaConditionValue,
  FormulaExpr,
  FormulaFunctions,
  FormulaOperand,
  FormulaRange,
  FormulaRangeFunctions,
  FormulaValue,
} from "../formula/expr";
import { createFormulaFunctionsContext, toExpr } from "../formula/expr";
import type { CellStyle } from "../styles/types";
import type { FormulaTables, NoFormulaTables } from "../formula/tables";

export type SummaryCellValue = string | number | boolean | Date | null | undefined;
export type SummaryFormulaFunction = "sum" | "average" | "count" | "min" | "max";

export interface SummaryColumnRangeContext {
  cells(): SummaryColumnCellsContext;
  rows(): SummaryColumnRowsContext;
}

/** A column's data cells in a summary formula. Also a range for `fx.call(...)`. */
export interface SummaryColumnCellsContext
  extends
    FormulaRange<string>,
    FormulaRangeFunctions<FormulaExpr<string, never>, FormulaValue<string, never>> {
  sum(): FormulaExpr<string, never>;
  average(): FormulaExpr<string, never>;
  count(): FormulaExpr<string, never>;
  min(): FormulaExpr<string, never>;
  max(): FormulaExpr<string, never>;
}

/** The physical cells of one logical row in `column.rows()`. Also a range for `fx.call(...)`. */
export interface SummaryRowCellsContext
  extends
    FormulaRange<string>,
    FormulaRangeFunctions<FormulaExpr<string, never>, FormulaValue<string, never>> {
  sum(): FormulaExpr<string, never>;
  average(): FormulaExpr<string, never>;
  count(): FormulaExpr<string, never>;
  min(): FormulaExpr<string, never>;
  max(): FormulaExpr<string, never>;
}

export interface SummaryColumnRowsContext {
  sum(
    resolver: (row: { cells(): SummaryRowCellsContext }) => FormulaValue<string, never>,
  ): SummaryRowAggregateExpr;
  average(
    resolver: (row: { cells(): SummaryRowCellsContext }) => FormulaValue<string, never>,
  ): SummaryRowAggregateExpr;
  count(
    resolver: (row: { cells(): SummaryRowCellsContext }) => FormulaConditionValue<string, never>,
  ): SummaryRowAggregateExpr;
  min(
    resolver: (row: { cells(): SummaryRowCellsContext }) => FormulaValue<string, never>,
  ): SummaryRowAggregateExpr;
  max(
    resolver: (row: { cells(): SummaryRowCellsContext }) => FormulaValue<string, never>,
  ): SummaryRowAggregateExpr;
}

/** `refs` in a summary formula. */
export interface SummaryFormulaRefs<TColumnId extends string = string> {
  /**
   * The summary cell of another column in the same summary row, such as the totals of `profit`
   * and `revenue` for a margin: `fx.safeDiv(refs.summary("profit"), refs.summary("revenue"))`.
   * Only columns declared before this one. That column must have a summary at this row, or
   * building the file throws.
   */
  summary(columnId: TColumnId): FormulaOperand<string, never>;
}

export interface SummaryFormulaBuilderContext<
  TColumnId extends string = string,
  TTables = NoFormulaTables,
> {
  column: SummaryColumnRangeContext;
  fx: FormulaFunctions<string, never>;
  refs: SummaryFormulaRefs<TColumnId>;
  /** The tables the schema declared with `.uses()`. */
  tables: FormulaTables<TTables, string, never>;
}

export type SummaryFormulaResolver = (
  context: SummaryFormulaBuilderContext<string, any>,
) => FormulaValue<string, never> | SummaryRowAggregateExpr;

export interface SummaryFormulaDefinition {
  kind: "formula";
  resolve: SummaryFormulaResolver;
}

export interface SummarySpacerDefinition {
  kind: "spacer";
}

export interface SummaryFormulaContext {
  startRow: number;
  endRow: number;
  column: number;
  logicalRows?: Array<{ startRow: number; endRow: number }>;
  /**
   * Set in a grouped table, and in a table with an autoFilter: `sum`, `average`, `count`, `min` and
   * `max` over the column become `SUBTOTAL()`, which skips the subtotal rows in the range and rows a
   * filter hides.
   */
  subtotal?: {
    /** The range holds subtotal rows, which any other function over it would count. */
    rangeHasSubtotals: boolean;
    /**
     * The range holds records only, no group label rows: `countA` becomes `SUBTOTAL(3)` too. Set for
     * a flat table with an autoFilter.
     */
    recordsOnly?: boolean;
    /** Names the summary in errors. */
    owner?: { columnId: string; summaryIndex: number };
  };
  /** The other summary cells of this summary row, for `refs.summary(id)`. */
  summaryRow?: {
    row: number;
    /** Worksheet column of a column's summary cell in this row, or `undefined` when it has none. */
    column(columnId: string): number | undefined;
    /** The value written in that cell, when it is already known. */
    value(columnId: string): import("../cell-data").CellData | undefined;
  };
  /** The tables the schema reads (`.uses()`). */
  tables?: import("../workbook/internal/cross-table").FormulaTableResolver;
}

export interface SummaryRowAggregateExpr {
  kind: "summary-row-aggregate";
  aggregate: "AVERAGE" | "COUNT" | "MAX" | "MIN" | "SUM";
  resolver: FormulaExpr<string, never>;
}

export interface SummaryConditionalStyleCellContext {
  current(): FormulaOperand<string, never>;
}

export interface SummaryConditionalStyleContext {
  cell: SummaryConditionalStyleCellContext;
  fx: FormulaFunctions<string, never>;
}

export interface SummaryConditionalStyleRule {
  condition: FormulaExpr<string, never>;
  style: CellStyle;
}

export interface SummaryConditionalStyleBuilder {
  when(
    condition: (context: SummaryConditionalStyleContext) => FormulaConditionValue<string, never>,
    style: CellStyle,
  ): SummaryConditionalStyleBuilder;
  done(): SummaryConditionalStyleRule[];
}

export type SummaryConditionalStyleInput =
  | SummaryConditionalStyleRule[]
  | ((builder: SummaryConditionalStyleBuilder) => SummaryConditionalStyleBuilder);

export type SummaryResolvedValue = SummaryCellValue | FormulaCell;

export interface SummaryDefinition<T, TAcc = unknown, TContext = unknown> {
  label?: string;
  init: () => TAcc;
  /** `context.ctx` is the table's context, the same one `finalize` and accessors receive. */
  step: (accumulator: TAcc, row: T, rowIndex: number, context: { ctx: TContext }) => TAcc;
  finalize: (accumulator: TAcc, context: { ctx: TContext }) => SummaryCellValue;
  formula?: SummaryFormulaDefinition;
  spacer?: SummarySpacerDefinition;
  format?: string | ((value: SummaryResolvedValue) => string | undefined);
  style?: CellStyle | ((value: SummaryResolvedValue) => CellStyle | undefined);
  conditionalStyle?: SummaryConditionalStyleInput;
}

export interface SummaryRuntime<TAcc = unknown> {
  accumulator: TAcc;
}

export function createSummaryRuntime<T, TAcc, TContext>(
  definition: SummaryDefinition<T, TAcc, TContext>,
): SummaryRuntime<TAcc> {
  return {
    accumulator: definition.init(),
  };
}

export function stepSummaryRuntime<T, TAcc, TContext>(
  definition: SummaryDefinition<T, TAcc, TContext>,
  runtime: SummaryRuntime<TAcc>,
  row: T,
  rowIndex: number,
  context: { ctx: TContext } = { ctx: undefined as TContext },
) {
  runtime.accumulator = definition.step(runtime.accumulator, row, rowIndex, context);
}

export function finalizeSummaryRuntime<T, TAcc, TContext>(
  definition: SummaryDefinition<T, TAcc, TContext>,
  runtime: SummaryRuntime<TAcc>,
  context: { ctx: TContext },
): SummaryCellValue {
  return definition.finalize(runtime.accumulator, context);
}

export function createSummaryConditionalStyleBuilder(): SummaryConditionalStyleBuilder {
  const rules: SummaryConditionalStyleRule[] = [];

  return {
    when(condition, style) {
      const context: SummaryConditionalStyleContext = {
        cell: {
          current() {
            return createSummaryConditionalOperand();
          },
        },
        fx: createSummaryConditionalFunctions(),
      };

      const value = condition(context);
      rules.push({
        condition: toSummaryConditionalExpr(value),
        style,
      });

      return this;
    },
    done() {
      return [...rules];
    },
  };
}

export function normalizeSummaryConditionalStyle(
  input?: SummaryConditionalStyleInput,
): SummaryConditionalStyleRule[] | undefined {
  if (!input) {
    return undefined;
  }

  if (Array.isArray(input)) {
    return input.length > 0 ? input : undefined;
  }

  const rules = input(createSummaryConditionalStyleBuilder()).done();
  return rules.length > 0 ? rules : undefined;
}

function createSummaryConditionalOperand(): FormulaOperand<string, never> {
  return createFormulaOperandFromExpr({ kind: "ref", columnId: "__summary_current__" });
}

function createSummaryConditionalFunctions(): FormulaFunctions<string, never> {
  return createFormulaFunctionsContext<string, never>();
}

function toSummaryConditionalExpr(value: FormulaConditionValue<string, never>) {
  if (typeof value === "object" && value !== null && "toExpr" in value) {
    return value.toExpr();
  }

  return value;
}

function createFormulaOperandFromExpr(
  expr: FormulaExpr<string, never>,
): FormulaOperand<string, never> {
  return {
    add(right) {
      return createFormulaOperandFromExpr({
        kind: "binary",
        op: "+",
        left: expr,
        right: toExpr(right),
      });
    },
    sub(right) {
      return createFormulaOperandFromExpr({
        kind: "binary",
        op: "-",
        left: expr,
        right: toExpr(right),
      });
    },
    mul(right) {
      return createFormulaOperandFromExpr({
        kind: "binary",
        op: "*",
        left: expr,
        right: toExpr(right),
      });
    },
    div(right) {
      return createFormulaOperandFromExpr({
        kind: "binary",
        op: "/",
        left: expr,
        right: toExpr(right),
      });
    },
    abs() {
      return createFormulaOperandFromExpr({ kind: "function", name: "ABS", args: [expr] });
    },
    round(decimals = 0) {
      return createFormulaOperandFromExpr({
        kind: "function",
        name: "ROUND",
        args: [expr, { kind: "literal", value: decimals }],
      });
    },
    eq(right) {
      return createFormulaConditionFromExpr({
        kind: "binary",
        op: "=",
        left: expr,
        right: toExpr(right),
      });
    },
    neq(right) {
      return createFormulaConditionFromExpr({
        kind: "binary",
        op: "<>",
        left: expr,
        right: toExpr(right),
      });
    },
    gt(right) {
      return createFormulaConditionFromExpr({
        kind: "binary",
        op: ">",
        left: expr,
        right: toExpr(right),
      });
    },
    gte(right) {
      return createFormulaConditionFromExpr({
        kind: "binary",
        op: ">=",
        left: expr,
        right: toExpr(right),
      });
    },
    lt(right) {
      return createFormulaConditionFromExpr({
        kind: "binary",
        op: "<",
        left: expr,
        right: toExpr(right),
      });
    },
    lte(right) {
      return createFormulaConditionFromExpr({
        kind: "binary",
        op: "<=",
        left: expr,
        right: toExpr(right),
      });
    },
    toExpr() {
      return expr;
    },
  };
}

function createFormulaConditionFromExpr(expr: FormulaExpr<string, never>) {
  return {
    and(right: FormulaConditionValue<string, never>) {
      return createFormulaConditionFromExpr({
        kind: "function",
        name: "AND",
        args: [expr, toSummaryConditionalExpr(right)],
      });
    },
    or(right: FormulaConditionValue<string, never>) {
      return createFormulaConditionFromExpr({
        kind: "function",
        name: "OR",
        args: [expr, toSummaryConditionalExpr(right)],
      });
    },
    not() {
      return createFormulaConditionFromExpr({ kind: "function", name: "NOT", args: [expr] });
    },
    toExpr() {
      return expr;
    },
  };
}
