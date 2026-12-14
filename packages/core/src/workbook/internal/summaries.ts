import { toWallClockValue } from "../../time-zone";
import {
  formulaCell,
  getCellPrimitiveValue,
  type CellData,
  type FormulaCell,
} from "../../cell-data";
import { measurePrimitiveValue, resolveColumnWidth } from "../../planner/metrics";
import { INDENT_WIDTH_PER_LEVEL } from "../../styles/padding";
import type { PrimitiveCellValue } from "../../schema/builder";
import { evaluateSummaryFormulaExpr, type FormulaRangeStats } from "../../formula/evaluate";
import { createSummaryBindings } from "../../planner/rows";
import { finalizeSummaryRuntime } from "../../summary/runtime";
import type { ResolvedColumn, SummaryBinding } from "../../planner/rows";
import type { PlannedSummaryCell } from "../types";
import type { CellStyle } from "../../styles/types";
import type {
  SummaryDefinition,
  SummaryFormulaContext,
  SummaryFormulaResolver,
  SummaryRowAggregateExpr,
  SummaryRowCellsContext,
  SummaryResolvedValue,
} from "../../summary/runtime";
import { toCellRef } from "../../ooxml/cells";
import {
  createFormulaFunctionsContext,
  createRangeFunctions,
  func,
  toExpr,
  withFormulaRange,
  type FormulaCollectionAggregateExpr,
  type FormulaExpr,
  type FormulaSeriesExpr,
  type FormulaValue,
} from "../../formula/expr";
import { normalizeSummaryConditionalStyle } from "../../summary/runtime";
import { createFormulaTables } from "../../formula/tables";
import { wrapExpr } from "../../formula/expr";
import { requireTables } from "../../planner/formula-serialize";
import { SUMMARY_CURRENT_CELL } from "./sheet-geometry";

export function resolveSummaryStyle<T extends object>(
  definition: SummaryDefinition<T>,
  value: SummaryResolvedValue,
  column?: ResolvedColumn<T>,
): CellStyle | undefined {
  const baseStyle =
    typeof definition.style === "function" ? definition.style(value) : definition.style;
  const numberFormat =
    typeof definition.format === "function" ? definition.format(value) : definition.format;

  const inheritedColumnStyle =
    definition.formula && column?.style && typeof column.style !== "function"
      ? column.style
      : undefined;
  const inheritedColumnFormat =
    definition.formula && column?.format && typeof column.format === "string"
      ? column.format
      : undefined;

  const resolvedStyle = baseStyle ?? inheritedColumnStyle;
  const resolvedFormat = numberFormat ?? inheritedColumnFormat;

  if (!resolvedStyle && !resolvedFormat) {
    return undefined;
  }

  return {
    ...(resolvedStyle ?? {}),
    ...(resolvedFormat ? { numFmt: resolvedFormat } : {}),
  };
}

export function groupSummaryRows(summaries: PlannedSummaryCell[]) {
  const grouped = new Map<number, PlannedSummaryCell[]>();

  for (const summary of summaries) {
    const row = grouped.get(summary.summaryIndex);
    if (row) {
      row.push(summary);
    } else {
      grouped.set(summary.summaryIndex, [summary]);
    }
  }

  return [...grouped.entries()].sort(([left], [right]) => left - right).map(([, row]) => row);
}

export function computeSummaries<T extends object>(
  columns: ResolvedColumn<T>[],
  rows: readonly T[],
  context?: unknown,
): PlannedSummaryCell[] {
  const summaryBindings = createSummaryBindings(columns);
  if (summaryBindings.length === 0) return [];
  const stepContext = { ctx: context };

  // Formula-only summaries use a no-op step reducer; only loop rows when at least one reducer steps.
  const activeBindings = summaryBindings.filter((binding) => !binding.definition.formula);
  if (activeBindings.length > 0) {
    for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
      const row = rows[rowIndex]!;
      for (let bi = 0; bi < activeBindings.length; bi += 1) {
        const binding = activeBindings[bi]!;
        binding.runtime.accumulator = binding.definition.step(
          binding.runtime.accumulator,
          row,
          rowIndex,
          stepContext,
        );
      }
    }
  }

  return buildPlannedSummaries(summaryBindings, columns, context);
}

export function buildPlannedSummaries<T extends object>(
  summaryBindings: Array<SummaryBinding<T>>,
  columns: ResolvedColumn<T>[],
  context?: unknown,
): PlannedSummaryCell[] {
  return summaryBindings.map((binding) => {
    const value = finalizeSummaryRuntime(binding.definition, binding.runtime, { ctx: context });
    const column = columns.find((candidate) => candidate.id === binding.columnId);

    return {
      columnId: binding.columnId,
      summaryIndex: binding.summaryIndex,
      value: toWallClockValue(value, column?.wallClock),
      style: resolveSummaryStyle(binding.definition, value, column),
      conditionalFormatting: buildSummaryConditionalFormatting(
        binding.definition,
        binding.columnId,
        binding.summaryIndex,
      ),
      unstyled: binding.definition.spacer?.kind === "spacer",
    };
  });
}

function buildSummaryConditionalFormatting<T extends object>(
  definition: SummaryDefinition<T>,
  columnId: string,
  summaryIndex: number,
) {
  const rules = normalizeSummaryConditionalStyle(definition.conditionalStyle);
  if (!rules || rules.length === 0) {
    return undefined;
  }

  return [
    {
      ref: `${columnId}#summary-${summaryIndex}`,
      rules: rules.map((rule, index) => ({
        formula: serializeSummaryConditionalExpr(rule.condition),
        priority: index + 1,
        style: rule.style,
      })),
    },
  ];
}

/**
 * The cells of one summary row, each resolved once and on demand, so a summary that reads another
 * with `refs.summary(id)` gets its value whatever the column order. A summary that reads itself,
 * directly or through others, stores no value.
 */
export function lazySummaryRow<V>(resolve: (columnId: string) => V | undefined) {
  const resolved = new Map<string, V | undefined>();
  const pending = new Set<string>();
  return (columnId: string): V | undefined => {
    if (resolved.has(columnId)) return resolved.get(columnId);
    if (pending.has(columnId)) return undefined;
    pending.add(columnId);
    try {
      const value = resolve(columnId);
      resolved.set(columnId, value);
      return value;
    } finally {
      pending.delete(columnId);
    }
  };
}

export function resolveSummaryValue<T>(params: {
  definition: SummaryDefinition<T>;
  value: SummaryResolvedValue;
  formulaContext?: SummaryFormulaContext;
  /** Names the summary in errors. */
  owner?: { columnId: string; summaryIndex: number };
  /**
   * The summarized column's body cells, folded. When set, a formula over the column stores the
   * value it computes (`formulaValues: "all"`).
   */
  rangeStats?: () => FormulaRangeStats;
}): SummaryResolvedValue {
  if (!params.definition.formula || !params.formulaContext) {
    return params.value;
  }

  return createSummaryFormulaCell(
    params.definition.formula.resolve,
    params.formulaContext,
    params.owner,
    params.rangeStats,
  );
}

function createSummaryFormulaCell(
  resolve: SummaryFormulaResolver,
  context: SummaryFormulaContext,
  owner?: { columnId: string; summaryIndex: number },
  rangeStats?: () => FormulaRangeStats,
): FormulaCell {
  const resolved = resolve({
    column: {
      cells() {
        return withFormulaRange(
          {
            sum() {
              return columnRangeFunction("SUM", context);
            },
            average() {
              return columnRangeFunction("AVERAGE", context);
            },
            count() {
              return columnRangeFunction("COUNT", context);
            },
            min() {
              return columnRangeFunction("MIN", context);
            },
            max() {
              return columnRangeFunction("MAX", context);
            },
            ...createRangeFunctions<FormulaExpr<string, never>, string, never>(
              SUMMARY_COLUMN_RANGE,
              (expr) => (context.endRow < context.startRow ? emptyRangeResult(expr) : expr),
            ),
          },
          SUMMARY_COLUMN_RANGE,
        );
      },
      rows() {
        const createRowAggregate = (
          aggregate: SummaryRowAggregateExpr["aggregate"],
          resolver: (row: { cells(): SummaryRowCellsContext }) => FormulaValue<string, never>,
        ): SummaryRowAggregateExpr => ({
          kind: "summary-row-aggregate",
          aggregate,
          resolver: toExpr(
            resolver({
              cells() {
                const rowAggregate = (
                  name: FormulaCollectionAggregateExpr["aggregate"],
                ): FormulaExpr<string, never> => ({
                  kind: "collection-aggregate",
                  aggregate: name,
                  target: SUMMARY_COLUMN_RANGE,
                });
                return withFormulaRange(
                  {
                    sum: () => rowAggregate("SUM"),
                    average: () => rowAggregate("AVERAGE"),
                    count: () => rowAggregate("COUNT"),
                    min: () => rowAggregate("MIN"),
                    max: () => rowAggregate("MAX"),
                    ...createRangeFunctions<FormulaExpr<string, never>, string, never>(
                      SUMMARY_COLUMN_RANGE,
                      (expr) => expr,
                    ),
                  },
                  SUMMARY_COLUMN_RANGE,
                );
              },
            }),
          ),
        });

        return {
          sum(resolver) {
            return createRowAggregate("SUM", resolver);
          },
          average(resolver) {
            return createRowAggregate("AVERAGE", resolver);
          },
          count(resolver) {
            return createRowAggregate("COUNT", resolver as never);
          },
          min(resolver) {
            return createRowAggregate("MIN", resolver);
          },
          max(resolver) {
            return createRowAggregate("MAX", resolver);
          },
        };
      },
    },
    fx: createFormulaFunctionsContext<string, never>(),
    refs: {
      summary: (columnId: string) =>
        wrapExpr<string, never>({ kind: "summary-ref", columnId }) as never,
    },
    tables: createFormulaTables() as never,
  });

  const formula =
    typeof resolved === "object" &&
    resolved !== null &&
    "kind" in resolved &&
    resolved.kind === "summary-row-aggregate"
      ? resolved
      : toExpr<string, never>(resolved);

  const summary =
    owner === undefined
      ? "A summary formula"
      : `Summary ${owner.summaryIndex + 1} of column '${owner.columnId}'`;
  let text: string;
  try {
    text = serializeSummaryFormulaExpr(
      formula,
      owner && context.subtotal
        ? { ...context, subtotal: { ...context.subtotal, owner } }
        : context,
    );
  } catch (error) {
    if (error instanceof Error && error.name === "CrossTableError") {
      throw new Error(`${summary}: ${error.message}`, { cause: error });
    }
    throw error;
  }
  if (text.length > EXCEL_MAX_FORMULA_CHARACTERS) {
    throw new Error(
      `${summary} is ${text.length.toLocaleString("en-US")} characters long, over Excel's limit of 8,192 characters for a formula. A row-aware formula (column.rows()) writes one term per record (${context.logicalRows?.length ?? 0} here). Use a reducer summary (summary.cell({ init, step, finalize })) for tables this large.`,
    );
  }

  // Row-aware formulas (column.rows()) and tables with no data rows store no value.
  const value =
    rangeStats && formula.kind !== "summary-row-aggregate" && context.endRow >= context.startRow
      ? evaluateSummaryFormulaExpr(formula, rangeStats(), {
          ...(context.tables ? { tables: context.tables.evaluator } : {}),
          ...(context.summaryRow ? { getSummaryValue: context.summaryRow.value } : {}),
        })
      : undefined;
  return formulaCell(text, value);
}

/**
 * `SUBTOTAL()` codes that count hidden rows but skip rows a filter hides and other `SUBTOTAL()`
 * cells. The 101-111 codes would also skip rows an outline folds, so a folded group would total 0.
 */
const SUBTOTAL_FUNCTION_CODES: Record<string, number> = {
  AVERAGE: 1,
  COUNT: 2,
  MAX: 4,
  MIN: 5,
  SUM: 9,
};
/** `COUNTA` as a `SUBTOTAL()`, for a range of records only: in a grouped table it counts the labels. */
const SUBTOTAL_COUNTA_CODE = 3;

/** Excel rejects a function call with more arguments than this. */
const EXCEL_MAX_FUNCTION_ARGUMENTS = 255;
/** Excel rejects formula text longer than this. */
const EXCEL_MAX_FORMULA_CHARACTERS = 8_192;

/**
 * `SUM` of per-record `SUM` (or `COUNT`) over contiguous records is the same as one `SUM` (or
 * `COUNT`) over the whole range. Other pairs differ: `MIN` of an all-text record is 0, for example.
 */
function collapseRowAggregate(
  expr: SummaryRowAggregateExpr,
  rows: Array<{ startRow: number; endRow: number }>,
  column: number,
) {
  const inner = expr.resolver;
  if (
    expr.aggregate !== "SUM" ||
    inner.kind !== "collection-aggregate" ||
    (inner.aggregate !== "SUM" && inner.aggregate !== "COUNT") ||
    inner.target.kind !== "series" ||
    inner.target.columnId !== "__summary_column__"
  ) {
    return undefined;
  }

  for (let index = 1; index < rows.length; index += 1) {
    if (rows[index]!.startRow !== rows[index - 1]!.endRow + 1) return undefined;
  }

  const first = rows[0]!;
  const last = rows[rows.length - 1]!;
  if (last.endRow < first.startRow) return undefined;
  return `${inner.aggregate}(${toCellRef(first.startRow, column)}:${toCellRef(last.endRow, column)})`;
}

/**
 * Splits one term per record into calls of at most 255 arguments, keeping the result exact.
 * Each term is a single value (never a range), which is what makes these rewrites equal:
 * SUM, MIN and MAX nest as themselves; COUNT becomes a SUM of group counts; AVERAGE becomes the
 * nested SUM divided by the number of terms, since AVERAGE counts every scalar argument it does not
 * reject.
 */
function nestRowAggregate(
  aggregate: SummaryRowAggregateExpr["aggregate"],
  parts: string[],
): string {
  switch (aggregate) {
    case "SUM":
    case "MIN":
    case "MAX":
      return nestCalls(aggregate, aggregate, parts);
    case "COUNT":
      return nestCalls("SUM", "COUNT", parts);
    case "AVERAGE":
      return `${nestCalls("SUM", "SUM", parts)}/${parts.length}`;
  }
}

function nestCalls(outer: string, inner: string, parts: string[]): string {
  if (parts.length <= EXCEL_MAX_FUNCTION_ARGUMENTS && outer === inner) {
    return `${outer}(${parts.join(",")})`;
  }

  const groups: string[] = [];
  for (let start = 0; start < parts.length; start += EXCEL_MAX_FUNCTION_ARGUMENTS) {
    groups.push(`${inner}(${parts.slice(start, start + EXCEL_MAX_FUNCTION_ARGUMENTS).join(",")})`);
  }
  return nestCalls(outer, outer, groups);
}

const SUMMARY_COLUMN_RANGE: FormulaSeriesExpr<string> = {
  kind: "series",
  columnId: "__summary_column__",
};

/**
 * A range function over a table with no data rows: Excel has no empty range to point at, so the
 * result is written as a constant (0 for counts and SUMIF, empty text for AVERAGEIF).
 */
function emptyRangeResult(expr: FormulaExpr<string, never>): FormulaExpr<string, never> {
  const name = expr.kind === "function" ? expr.name : "";
  return { kind: "literal", value: name === "AVERAGEIF" ? "" : 0 };
}

function columnRangeFunction(
  name: "SUM" | "AVERAGE" | "COUNT" | "MIN" | "MAX",
  context: SummaryFormulaContext,
): FormulaExpr<string, never> {
  if (context.endRow < context.startRow) {
    return {
      kind: "literal",
      value: name === "SUM" || name === "COUNT" ? 0 : "",
    };
  }

  return func(name, [SUMMARY_COLUMN_RANGE]);
}

function serializeSummaryFormulaExpr(
  expr: FormulaExpr<string, never> | SummaryRowAggregateExpr,
  context: SummaryFormulaContext,
): string {
  if (expr.kind === "summary-row-aggregate") {
    if (!context.logicalRows) {
      throw new Error("Logical row metadata is required for row-aware summary formulas.");
    }

    const parts = context.logicalRows.map((row) =>
      serializeSummaryRowFormulaExpr(expr.resolver, {
        ...context,
        startRow: row.startRow,
        endRow: row.endRow,
      }),
    );

    if (parts.length === 0) {
      return expr.aggregate === "SUM" || expr.aggregate === "COUNT" ? "0" : '""';
    }

    const flat = `${expr.aggregate}(${parts.join(",")})`;
    if (
      parts.length <= EXCEL_MAX_FUNCTION_ARGUMENTS &&
      flat.length <= EXCEL_MAX_FORMULA_CHARACTERS
    ) {
      return flat;
    }

    return (
      collapseRowAggregate(expr, context.logicalRows, context.column) ??
      nestRowAggregate(expr.aggregate, parts)
    );
  }

  if (expr.kind === "literal") {
    if (typeof expr.value === "string") {
      return `"${expr.value.replaceAll('"', '""')}"`;
    }

    if (typeof expr.value === "boolean") {
      return expr.value ? "TRUE" : "FALSE";
    }

    return String(expr.value);
  }

  if (expr.kind === "ref") {
    return toCellRef(context.startRow, context.column);
  }

  if (expr.kind === "series" && expr.columnId === "__summary_column__") {
    return `${toCellRef(context.startRow, context.column)}:${toCellRef(context.endRow, context.column)}`;
  }

  if (expr.kind === "series" || expr.kind === "collection-aggregate") {
    throw new Error(`Unsupported summary formula expression kind '${expr.kind}'.`);
  }

  if (expr.kind === "summary-ref") {
    const column = context.summaryRow?.column(expr.columnId);
    if (column === undefined || !context.summaryRow) {
      throw Object.assign(
        new Error(
          `it reads refs.summary("${expr.columnId}"), but column '${expr.columnId}' has no summary in this summary row. Give it one at the same position, or use s.empty() to keep the rows aligned.`,
        ),
        { name: "CrossTableError" },
      );
    }
    return toCellRef(context.summaryRow.row, column);
  }

  if (expr.kind === "table-range") {
    return requireTables(context.tables).range(expr);
  }

  if (expr.kind === "function") {
    const empty = context.tables?.emptyCall(expr.name, expr.args);
    if (empty !== undefined) return empty;
    if (context.endRow < context.startRow && expr.args.some(isSummaryColumnRange)) {
      // No data rows, so no range to pass: the call has no value to compute.
      return '""';
    }

    if (context.subtotal && expr.args.some(isSummaryColumnRange)) {
      const code =
        SUBTOTAL_FUNCTION_CODES[expr.name] ??
        (context.subtotal.recordsOnly && expr.name === "COUNTA" ? SUBTOTAL_COUNTA_CODE : undefined);
      if (code !== undefined && expr.args.length === 1) {
        return `SUBTOTAL(${code},${serializeSummaryFormulaExpr(expr.args[0]!, context)})`;
      }
      if (context.subtotal.rangeHasSubtotals) {
        const owner = context.subtotal.owner;
        const summary =
          owner === undefined
            ? "A summary formula"
            : `Summary ${owner.summaryIndex + 1} of column '${owner.columnId}'`;
        throw new Error(
          `${summary} calls ${expr.name}() over the column in a grouped table with subtotals. The range holds the subtotal rows, which ${expr.name}() would count. Use sum, average, count, min or max (written as SUBTOTAL(), which skips them), column.rows(), or summary.cell().`,
        );
      }
    }

    return `${expr.name}(${expr.args.map((arg) => serializeSummaryFormulaExpr(arg, context)).join(",")})`;
  }

  if (expr.kind === "scope-aggregate") {
    throw new Error("Scope formula aggregates are not supported in summary formulas.");
  }

  return `(${serializeSummaryFormulaExpr(expr.left, context)}${expr.op}${serializeSummaryFormulaExpr(expr.right, context)})`;
}

function isSummaryColumnRange(expr: FormulaExpr<string, never>) {
  return expr.kind === "series" && expr.columnId === SUMMARY_COLUMN_RANGE.columnId;
}

function serializeSummaryRowFormulaExpr(
  expr: FormulaExpr<string, never>,
  context: SummaryFormulaContext,
): string {
  if (expr.kind === "literal") {
    if (typeof expr.value === "string") {
      return `"${expr.value.replaceAll('"', '""')}"`;
    }

    if (typeof expr.value === "boolean") {
      return expr.value ? "TRUE" : "FALSE";
    }

    return String(expr.value);
  }

  if (expr.kind === "series") {
    if (expr.columnId !== "__summary_column__") {
      throw new Error(`Unknown summary row series reference '${expr.columnId}'.`);
    }

    if (context.endRow < context.startRow) {
      return '""';
    }

    return `${toCellRef(context.startRow, context.column)}:${toCellRef(context.endRow, context.column)}`;
  }

  if (expr.kind === "collection-aggregate") {
    const range = serializeSummaryRowFormulaExpr(expr.target, context);
    return `${expr.aggregate}(${range})`;
  }

  if (expr.kind === "ref") {
    return toCellRef(context.startRow, context.column);
  }

  if (expr.kind === "function") {
    return `${expr.name}(${expr.args.map((arg) => serializeSummaryRowFormulaExpr(arg, context)).join(",")})`;
  }

  if (expr.kind === "scope-aggregate") {
    throw new Error("Scope formula aggregates are not supported in summary formulas.");
  }

  if (expr.kind === "table-range") {
    return requireTables(context.tables).range(expr);
  }

  if (expr.kind !== "binary") {
    throw new Error("Unsupported summary row formula expression kind.");
  }

  return `(${serializeSummaryRowFormulaExpr(expr.left, context)}${expr.op}${serializeSummaryRowFormulaExpr(expr.right, context)})`;
}

function serializeSummaryConditionalExpr(expr: FormulaExpr<string, never>): string {
  if (expr.kind === "literal") {
    if (typeof expr.value === "string") {
      return `"${expr.value.replaceAll('"', '""')}"`;
    }

    if (typeof expr.value === "boolean") {
      return expr.value ? "TRUE" : "FALSE";
    }

    return String(expr.value);
  }

  if (expr.kind === "ref") {
    if (expr.columnId !== "__summary_current__") {
      throw new Error(`Unknown summary conditional reference '${expr.columnId}'.`);
    }

    return SUMMARY_CURRENT_CELL;
  }

  if (expr.kind === "series" || expr.kind === "collection-aggregate") {
    throw new Error(`Unsupported summary conditional expression kind '${expr.kind}'.`);
  }

  if (expr.kind === "function") {
    return `${expr.name}(${expr.args.map(serializeSummaryConditionalExpr).join(",")})`;
  }

  if (expr.kind === "scope-aggregate") {
    throw new Error("Scope references are not supported in summary conditional styles.");
  }

  if (expr.kind !== "binary") {
    throw new Error("Unsupported summary conditional expression kind.");
  }

  return `(${serializeSummaryConditionalExpr(expr.left)}${expr.op}${serializeSummaryConditionalExpr(expr.right)})`;
}

/** Most characters Excel shows for a number in the General format, such as 3.333333333. */
const GENERAL_NUMBER_WIDTH = 11;

/**
 * Width, in characters, a summary or totals cell needs: its stored value in its number format,
 * wider when bold, plus its indent. Body cells alone can leave a summary such as an average of
 * whole numbers (3.333333333) showing `#####`.
 */
export function measureTrailerCellWidth(
  value: CellData | undefined,
  style: CellStyle | undefined,
  columnNumFmt: string | null | undefined,
) {
  const primitive = value === undefined ? undefined : getCellPrimitiveValue(value);
  if (primitive === undefined || primitive === null || primitive === "") return 0;
  const numFmt = style?.numFmt ?? columnNumFmt;
  let width =
    typeof primitive === "number" && !numFmt
      ? Math.min(String(primitive).length, GENERAL_NUMBER_WIDTH)
      : measurePrimitiveValue(primitive as PrimitiveCellValue, numFmt);
  if (style?.font?.bold) width = Math.ceil(width * 1.1);
  return width + (style?.alignment?.indent ?? 0) * INDENT_WIDTH_PER_LEVEL;
}

/** Widens a column's auto width to fit a summary or totals cell, within its width options. */
export function widenColumnForTrailer(
  columnWidths: Map<string, number>,
  column: ResolvedColumn<any>,
  measuredWidth: number,
) {
  if (measuredWidth === 0) return;
  columnWidths.set(
    column.id,
    resolveColumnWidth({
      column,
      currentWidth: columnWidths.get(column.id) ?? 0,
      measuredWidth,
    }),
  );
}
