/**
 * Which formula cells also store the value typed-xlsx computes at export time, for readers that
 * do not recalculate (file previews, pandas, openpyxl). Excel recalculates on open either way.
 *
 * - `"all"`: every formula the evaluator can compute for certain: report and Excel table formula
 *   columns, totals rows, and summary formulas over a column (`s.formula("sum")`).
 * - `"excel-table"`: only Excel table formula columns and totals rows (the behaviour before 5.4).
 */
export type WorkbookFormulaValues = "all" | "excel-table";

export const DEFAULT_FORMULA_VALUES: WorkbookFormulaValues = "all";

export function storesFormulaValues(
  option: WorkbookFormulaValues | undefined,
  kind: "report" | "excel-table",
) {
  return kind === "excel-table" || (option ?? DEFAULT_FORMULA_VALUES) === "all";
}
