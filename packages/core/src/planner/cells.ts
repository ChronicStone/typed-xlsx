import type { PrimitiveCellValue, SchemaContext } from "../schema/builder";
import { formulaCell, getCellPrimitiveValue, type CellData, type FormulaError } from "../cell-data";
import {
  createFormulaFunctionsContext,
  createFormulaRefs,
  createFormulaRowContext,
  toExpr,
  type FormulaExpr,
} from "../formula/expr";
import type { FormulaEvaluationContext } from "../formula/evaluate";
import { withFormulaColumnId } from "../formula/empty-scope";
import { assertSafeHyperlinkTarget } from "../ooxml/cells";
import { resolveLazyText } from "../text";
import { resolveNoteValue, type ResolvedCellNote } from "../notes/types";
import { resolveFormulaScopeColumns, serializeFormulaExpr } from "./formula-serialize";
import type { PlannedHyperlink, ResolvedColumn } from "./rows";
import { createFormulaTables } from "../formula/tables";
import type { FormulaTableResolver } from "../workbook/internal/cross-table";

export type RowSeriesMode = "scalar" | "expanded";

export function createRowSeriesBoundsByColumnId(
  seriesModeByColumnId: Map<string, RowSeriesMode>,
  rowStartIndex: number,
  rowHeight: number,
) {
  return new Map(
    [...seriesModeByColumnId.entries()].map(([columnId, mode]) => [
      columnId,
      {
        startRow: rowStartIndex,
        endRow: rowStartIndex + (mode === "expanded" ? rowHeight - 1 : 0),
      },
    ]),
  );
}

export function createReferenceRowsByColumnId(
  seriesModeByColumnId: Map<string, RowSeriesMode>,
  rowStartIndex: number,
  subRowIndex: number,
) {
  return new Map(
    [...seriesModeByColumnId.entries()].map(([columnId, mode]) => [
      columnId,
      mode === "expanded" ? rowStartIndex + subRowIndex : rowStartIndex,
    ]),
  );
}

/** Reads as unknown to the evaluator: a formula cell with no stored value. */
const NOT_PLANNED = formulaCell("");

export function createFormulaEvaluationContext<T extends object>(params: {
  columns: ResolvedColumn<T>[];
  valuesByColumnId: Map<string, CellData[]>;
  seriesModeByColumnId: Map<string, RowSeriesMode>;
  subRowIndex: number;
  tables?: FormulaTableResolver;
}): FormulaEvaluationContext {
  const getColumnValue = (columnId: string): CellData => {
    const values = params.valuesByColumnId.get(columnId);
    if (!values) {
      // A column to the right of the formula is planned later: its value is not known yet.
      return NOT_PLANNED;
    }

    const index = params.seriesModeByColumnId.get(columnId) === "expanded" ? params.subRowIndex : 0;
    return values[index] ?? null;
  };

  return {
    getColumnValue,
    getColumnSeries(columnId) {
      return params.valuesByColumnId.get(columnId) ?? [NOT_PLANNED];
    },
    getScopeValues(scopeId) {
      return resolveFormulaScopeColumns(params.columns, scopeId).map((column) =>
        getColumnValue(column.id),
      );
    },
    ...(params.tables ? { tables: params.tables.evaluator } : {}),
  };
}

export function formulaUsesExpandedRefs<T extends object>(
  expr: FormulaExpr<string, string>,
  seriesModeByColumnId: Map<string, RowSeriesMode>,
  columns: ResolvedColumn<T>[],
): boolean {
  if (expr.kind === "literal") {
    return false;
  }

  if (expr.kind === "ref") {
    return seriesModeByColumnId.get(expr.columnId) === "expanded";
  }

  if (expr.kind === "series") {
    return true;
  }

  if (expr.kind === "collection-aggregate") {
    return seriesModeByColumnId.get(expr.target.columnId) === "expanded";
  }

  if (expr.kind === "scope-aggregate") {
    return resolveFormulaScopeColumns(columns, expr.scopeId).some(
      (column) => seriesModeByColumnId.get(column.id) === "expanded",
    );
  }

  if (expr.kind === "function") {
    return expr.args.some((arg) => formulaUsesExpandedRefs(arg, seriesModeByColumnId, columns));
  }

  if (expr.kind !== "binary") {
    return false;
  }

  return (
    formulaUsesExpandedRefs(expr.left, seriesModeByColumnId, columns) ||
    formulaUsesExpandedRefs(expr.right, seriesModeByColumnId, columns)
  );
}

export function formulaUsesSeriesAggregate(expr: FormulaExpr<string, string>): boolean {
  if (expr.kind === "literal" || expr.kind === "ref" || expr.kind === "scope-aggregate") {
    return false;
  }

  if (expr.kind === "series" || expr.kind === "collection-aggregate") {
    return true;
  }

  if (expr.kind === "function") {
    return expr.args.some((arg) => formulaUsesSeriesAggregate(arg));
  }

  if (expr.kind !== "binary") {
    return false;
  }

  return formulaUsesSeriesAggregate(expr.left) || formulaUsesSeriesAggregate(expr.right);
}

export function invokeRowHyperlink<T extends object>(params: {
  hyperlink: Extract<NonNullable<ResolvedColumn<T>["hyperlink"]>, (...args: any[]) => unknown>;
  row: T;
  rowIndex: number;
  subRowIndex: number;
  ctx?: SchemaContext;
}) {
  if (params.hyperlink.length >= 2) {
    return (
      params.hyperlink as (
        row: T,
        rowIndex: number,
        subRowIndex: number,
      ) => string | PlannedHyperlink | null | undefined
    )(params.row, params.rowIndex, params.subRowIndex);
  }

  return (params.hyperlink as (context: unknown) => string | PlannedHyperlink | null | undefined)({
    ...params.row,
    ctx: params.ctx,
    row: params.row,
    rowIndex: params.rowIndex,
    subRowIndex: params.subRowIndex,
  });
}

export function buildFormulaExpr<T extends object>(
  formula: NonNullable<ResolvedColumn<T>["formula"]>,
  ctx: SchemaContext | undefined,
): FormulaExpr<string, string> {
  return toExpr(
    formula({
      row: createFormulaRowContext<any, any>(),
      refs: createFormulaRefs<any, any, any>(),
      fx: createFormulaFunctionsContext<any, any>(),
      ctx: ctx as never,
      tables: createFormulaTables() as never,
    } as Parameters<NonNullable<ResolvedColumn<T>["formula"]>>[0]),
  );
}

const formulaExprCache = new WeakMap<
  object,
  { ctx: SchemaContext | undefined; byColumnId: Map<string, FormulaExpr<string, string>> }
>();

// A table keeps one `columns` array and one context for all its rows. The formula callback
// only sees DSL helpers and that context, so its expression is built once per table, not per row.
export function getTableFormulaExpr<T extends object>(
  columns: ResolvedColumn<T>[],
  column: ResolvedColumn<T>,
  formula: NonNullable<ResolvedColumn<T>["formula"]>,
  ctx: SchemaContext | undefined,
): FormulaExpr<string, string> {
  let entry = formulaExprCache.get(columns);
  if (!entry || entry.ctx !== ctx) {
    entry = { ctx, byColumnId: new Map() };
    formulaExprCache.set(columns, entry);
  }

  let expr = entry.byColumnId.get(column.id);
  if (!expr) {
    expr = buildFormulaExpr(formula, ctx);
    entry.byColumnId.set(column.id, expr);
  }

  return expr;
}

export function invokeRowTransform<T extends object>(params: {
  transform: NonNullable<ResolvedColumn<T>["transform"]>;
  value: unknown;
  row: T;
  rowIndex: number;
  ctx?: SchemaContext;
}) {
  if (params.transform.length >= 2) {
    return (
      params.transform as (value: unknown, row: T, rowIndex: number) => CellData | CellData[]
    )(params.value, params.row, params.rowIndex);
  }

  return (params.transform as (context: unknown) => CellData | CellData[])({
    ...params.row,
    ctx: params.ctx,
    row: params.row,
    rowIndex: params.rowIndex,
    value: params.value,
  });
}

export function resolveCellHyperlink<T extends object>(params: {
  column: ResolvedColumn<T>;
  row: T;
  rowIndex: number;
  subRowIndex: number;
  ctx?: SchemaContext;
}): PlannedHyperlink | undefined {
  const hyperlink = params.column.hyperlink;
  if (!hyperlink) {
    return undefined;
  }

  const resolved =
    typeof hyperlink === "function"
      ? invokeRowHyperlink({
          ctx: params.ctx,
          hyperlink,
          row: params.row,
          rowIndex: params.rowIndex,
          subRowIndex: params.subRowIndex,
        })
      : hyperlink;

  if (!resolved) {
    return undefined;
  }

  assertSafeHyperlinkTarget(
    typeof resolved === "string" ? resolved : resolved.target,
    params.column.id,
  );

  if (typeof resolved === "string") {
    return { target: resolved };
  }

  return {
    ...resolved,
    tooltip: resolveLazyText(resolved.tooltip, {
      ...params.row,
      ctx: params.ctx,
      row: params.row,
      rowIndex: params.rowIndex,
      subRowIndex: params.subRowIndex,
    }),
  };
}

export function resolveFormulaCell<T extends object>(params: {
  column: ResolvedColumn<T>;
  columns: ResolvedColumn<T>[];
  expr?: FormulaExpr<string, string>;
  formulaMode: "report" | "excel-table";
  tableName?: string;
  rowIndex: number;
  ctx?: SchemaContext;
  referenceRowsByColumnId?: Map<string, number>;
  rowSeriesBoundsByColumnId?: Map<string, { startRow: number; endRow: number }>;
  value?: PrimitiveCellValue | FormulaError;
  tables?: FormulaTableResolver;
}) {
  if (!params.column.formula) {
    return undefined;
  }

  const expr = params.expr ?? buildFormulaExpr(params.column.formula, params.ctx);

  return formulaCell(
    withFormulaColumnId(params.column.id, () =>
      serializeFormulaExpr(
        expr,
        params.columns,
        params.rowIndex,
        params.formulaMode,
        params.tableName,
        params.referenceRowsByColumnId,
        params.rowSeriesBoundsByColumnId,
        params.tables,
      ),
    ),
    params.value,
  );
}

const PROBE_ROW_A = 900_000_000;
const PROBE_ROW_B = 800_000_000;

function formulaRowNumber(rowIndex: number) {
  return String(rowIndex + 2);
}

/**
 * Compiles a formula column for records that fill one row, where every reference points at the
 * record's own row. The formula is serialized at two far-apart probe rows; when both split into
 * the same text around their row number, later rows only splice in their own number. Returns
 * undefined when they do not line up (a literal that contains a probe number, for example), and
 * the caller serializes each row instead.
 */
export function compileSingleRowFormula<T extends object>(params: {
  column: ResolvedColumn<T>;
  columns: ResolvedColumn<T>[];
  expr: FormulaExpr<string, string>;
  formulaMode: "report" | "excel-table";
  tableName?: string;
  tables?: FormulaTableResolver;
}): ((rowIndex: number) => string) | undefined {
  // Series bounds exist for this column and the ones before it, as when rows are serialized one
  // by one, so a reference to a later column still fails the same way.
  const knownColumns = params.columns.slice(0, params.columns.indexOf(params.column) + 1);
  const serializeAt = (rowIndex: number) =>
    withFormulaColumnId(params.column.id, () =>
      serializeFormulaExpr(
        params.expr,
        params.columns,
        rowIndex,
        params.formulaMode,
        params.tableName,
        new Map(knownColumns.map((column) => [column.id, rowIndex])),
        new Map(
          knownColumns.map((column) => [column.id, { startRow: rowIndex, endRow: rowIndex }]),
        ),
        params.tables,
      ),
    );
  const parts = serializeAt(PROBE_ROW_A).split(formulaRowNumber(PROBE_ROW_A));
  const check = serializeAt(PROBE_ROW_B).split(formulaRowNumber(PROBE_ROW_B));
  if (parts.length !== check.length || parts.some((part, index) => part !== check[index])) {
    return undefined;
  }

  if (parts.length === 1) {
    const formula = parts[0]!;
    return () => formula;
  }
  if (parts.length === 2) {
    const p0 = parts[0]!;
    const p1 = parts[1]!;
    return (rowIndex) => `${p0}${rowIndex + 2}${p1}`;
  }
  if (parts.length === 3) {
    const p0 = parts[0]!;
    const p1 = parts[1]!;
    const p2 = parts[2]!;
    return (rowIndex) => {
      const r = rowIndex + 2;
      return `${p0}${r}${p1}${r}${p2}`;
    };
  }
  if (parts.length === 4) {
    const p0 = parts[0]!;
    const p1 = parts[1]!;
    const p2 = parts[2]!;
    const p3 = parts[3]!;
    return (rowIndex) => {
      const r = rowIndex + 2;
      return `${p0}${r}${p1}${r}${p2}${r}${p3}`;
    };
  }

  return (rowIndex) => parts.join(String(rowIndex + 2));
}

/** The note of one body cell, or `undefined` when the column has none for it. */
export function resolveCellNote<T extends object>(params: {
  column: ResolvedColumn<T>;
  row: T;
  rowIndex: number;
  subRowIndex: number;
  value: CellData;
  ctx?: SchemaContext;
}): ResolvedCellNote | undefined {
  const note = params.column.note;
  if (note === undefined) return undefined;
  if (typeof note !== "function") return resolveNoteValue(note);

  return resolveNoteValue(
    note({
      ...params.row,
      ctx: params.ctx,
      row: params.row,
      rowIndex: params.rowIndex,
      subRowIndex: params.subRowIndex,
      value: getCellPrimitiveValue(params.value),
    } as never),
  );
}
