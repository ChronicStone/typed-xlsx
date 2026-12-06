import { createFormulaFunctionsContext, type FormulaExpr } from "../formula/expr";
import { collectTableRanges, createTable } from "../formula/tables";
import type { BlockReduceDefinition, BlockRefs, BlockTable } from "./types";

/**
 * The name a block KPI's table reads go by: the sheet and the table id. Formulas see it as the
 * name of a table, like the names a schema declares with `.uses()`.
 */
export function blockTableName(sheet: string, table: string) {
  return `${sheet}\u0000${table}`;
}

/** The sheet and table a block KPI name stands for. */
export function parseBlockTableName(name: string) {
  const at = name.indexOf("\u0000");
  return { sheet: name.slice(0, at), table: name.slice(at + 1) };
}

/** How a block KPI's table is written in messages: as the KPI wrote it. */
export function describeBlockTable(name: string, currentSheet?: string) {
  const { sheet, table } = parseBlockTableName(name);
  return sheet === currentSheet
    ? `refs.table("${table}")`
    : `refs.sheet("${sheet}").table("${table}")`;
}

/** A field or KPI value computed in TypeScript: `reduce` of the table named `table`. */
export interface BlockReducer {
  kind: "block-reduce";
  /** The table, by its block name: sheet and id. */
  table: string;
  init: () => unknown;
  step: (accumulator: unknown, row: unknown, rowIndex: number) => unknown;
  finalize?: (accumulator: unknown) => unknown;
}

/** Whether a field or KPI value is a `reduce(...)`. */
export function isBlockReducer(value: unknown): value is BlockReducer {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { kind?: unknown }).kind === "block-reduce" &&
    typeof (value as { table?: unknown }).table === "string"
  );
}

function createBlockReducer(table: string, definition: unknown): BlockReducer {
  const { init, step, finalize } = (definition ?? {}) as Partial<BlockReducer>;
  if (
    typeof init !== "function" ||
    typeof step !== "function" ||
    (finalize !== undefined && typeof finalize !== "function")
  ) {
    throw new Error(
      `reduce() of table "${parseBlockTableName(table).table}" takes { init, step, finalize? } functions, such as { init: () => 0, step: (total, row) => total + row.amount }.`,
    );
  }
  return { kind: "block-reduce", table, init, step, ...(finalize ? { finalize } : {}) };
}

/** A table for field and KPI values: its columns for formulas, and `reduce`. */
export function createBlockTable(name: string): BlockTable<any, any> {
  return {
    ...createTable(name),
    reduce: (definition: BlockReduceDefinition<unknown, unknown>) =>
      createBlockReducer(name, definition),
  } as unknown as BlockTable<any, any>;
}

/** Runtime refs handed to block callbacks. */
export function createBlockRefs(currentSheet: string): BlockRefs<any, string> {
  const sheetRefs = (sheet: string) => ({
    table: (table: string) => createBlockTable(blockTableName(sheet, table)),
  });
  return {
    ...sheetRefs(currentSheet),
    sheet: (sheetName: string) => sheetRefs(sheetName),
  } as unknown as BlockRefs<any, string>;
}

/** `fx` handed to block callbacks. */
export function createBlockFormulaFunctions() {
  return createFormulaFunctionsContext<never, never>();
}

/** Whether a KPI value is a formula, made by `refs` or `fx`, rather than a static value. */
export function isBlockFormula(value: unknown): value is { toExpr(): FormulaExpr<string, string> } {
  return (
    typeof value === "object" &&
    value !== null &&
    !(value instanceof Date) &&
    typeof (value as { toExpr?: unknown }).toExpr === "function"
  );
}

/** The names of the tables a KPI formula reads, in order. */
export function blockFormulaTables(expr: FormulaExpr<string, string>) {
  return [...new Set(collectTableRanges(expr).map((range) => range.table))];
}
