import type { PrimitiveCellValue } from "./schema/builder";
import { isRichText, type RichText } from "./rich-text";

// Private brand: only cells built by `formulaCell` are written as formulas. A row value that merely
// looks like `{ kind: "formula", formula: "..." }` must never become a live formula.
const FORMULA_CELL = Symbol("typed-xlsx.formula-cell");

/** Error results a formula's stored value can hold. Only errors the evaluator is certain of. */
export type FormulaErrorCode = "#DIV/0!" | "#N/A";

/** An Excel error value computed at export time, stored as `<c t="e">`. */
export class FormulaError {
  constructor(readonly code: FormulaErrorCode) {}
}

export interface FormulaCell {
  kind: "formula";
  formula: string;
  value?: PrimitiveCellValue;
  /** Set instead of `value` when the formula's result is an Excel error. */
  error?: FormulaErrorCode;
  readonly [FORMULA_CELL]: true;
}

export type CellData = PrimitiveCellValue | FormulaCell | RichText;

// The brand sits on the prototype, so it is not an own property of each cell.
class BrandedFormulaCell implements FormulaCell {
  readonly kind = "formula";
  readonly formula: string;
  readonly value?: PrimitiveCellValue;
  readonly error?: FormulaErrorCode;

  get [FORMULA_CELL](): true {
    return true;
  }

  constructor(formula: string, result?: PrimitiveCellValue | FormulaError) {
    this.formula = formula;
    if (result instanceof FormulaError) this.error = result.code;
    else if (result !== undefined) this.value = result;
  }
}

/**
 * A formula cell, with the result Excel would compute when it is known: a value, an error, or
 * `undefined` to store none (Excel computes it on open).
 */
export function formulaCell(
  formula: string,
  result?: PrimitiveCellValue | FormulaError,
): FormulaCell {
  return new BrandedFormulaCell(formula, result);
}

/** The stored result of a formula cell, as `formulaCell` takes it. */
export function formulaCellResult(cell: FormulaCell): PrimitiveCellValue | FormulaError {
  return cell.error ? new FormulaError(cell.error) : cell.value;
}

export function isFormulaCell(value: unknown): value is FormulaCell {
  return typeof value === "object" && value !== null && FORMULA_CELL in value;
}

/** The value a cell reads as: a formula's cached value, or the plain text of rich text. */
export function getCellPrimitiveValue(value: CellData): PrimitiveCellValue {
  if (isFormulaCell(value)) return value.value ?? null;
  return isRichText(value) ? value.text : value;
}

/**
 * A bigint Excel can hold exactly is written as a number. A larger one would lose digits as a
 * number (Excel keeps 15 significant digits), so it is written as text.
 */
export function bigintCellValue(value: bigint): number | string {
  const asNumber = Number(value);
  return Number.isSafeInteger(asNumber) ? asNumber : value.toString();
}
