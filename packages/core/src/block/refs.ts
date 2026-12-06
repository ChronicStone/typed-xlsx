import { createFormulaFunctionsContext, type FormulaExpr } from "../formula/expr";
import { collectTableRanges, createTable } from "../formula/tables";
import type { BlockRefs } from "./types";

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

/** Runtime refs handed to block callbacks. */
export function createBlockRefs(currentSheet: string): BlockRefs<any, string> {
  const sheetRefs = (sheet: string) => ({
    table: (table: string) => createTable(blockTableName(sheet, table)),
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
