import { getCellPrimitiveValue, isFormulaCell, type CellData } from "../cell-data";
import type { FormulaExpr } from "../formula/expr";
import type { CellStyle } from "./types";

/**
 * Space between a cell's text and its borders, in Excel indent levels. Excel has no cell padding,
 * so the writer uses the cell's indent on the side the value is aligned to. `0` turns it off.
 */
export type CellPadding = 0 | 1 | 2;

/** Padding when neither the table, its theme nor its schema's theme sets one. */
export const DEFAULT_CELL_PADDING: CellPadding = 1;

/**
 * Column width, in characters, that one indent level takes. ECMA-376 makes a level three spaces,
 * about 1.4 digits in Calibri 11; two keeps right-aligned numbers clear of `###`.
 */
const INDENT_WIDTH_PER_LEVEL = 2;

/** Side a cell's padding goes on; `"none"` for a value Excel centres, such as a boolean. */
export type PaddingSide = "left" | "right" | "none";

/**
 * Side a formula's result shows on when the file holds no cached result, read from its expression:
 * arithmetic, aggregates, `abs` and `round` give numbers (right), a text literal gives text (left),
 * comparisons and `and`, `or`, `not` give booleans (none). `if` takes the side of its branches.
 * A bare reference to another column gives `undefined`: the column's number format decides.
 */
export function formulaPaddingSide(expr: FormulaExpr): PaddingSide | undefined {
  switch (expr.kind) {
    case "literal":
      return typeof expr.value === "string"
        ? "left"
        : typeof expr.value === "number"
          ? "right"
          : "none";
    case "ref":
    case "series":
      return undefined;
    case "collection-aggregate":
    case "scope-aggregate":
      return "right";
    case "binary":
      return expr.op === "+" || expr.op === "-" || expr.op === "*" || expr.op === "/"
        ? "right"
        : "none";
    case "function":
      if (expr.name === "IF") {
        return (
          (expr.args[1] && formulaPaddingSide(expr.args[1])) ??
          (expr.args[2] && formulaPaddingSide(expr.args[2]))
        );
      }
      return expr.name === "AND" || expr.name === "OR" || expr.name === "NOT" ? "none" : "right";
  }
}

/**
 * Side a cell with general alignment shows its value on: text on the left, numbers and dates on
 * the right. Booleans and errors are centred, and an empty cell shows nothing, so they get none.
 * A formula with no cached result takes the side its column's expression gives, else its number
 * format's: a number format other than text means a number.
 */
function generalAlignmentSide(
  value: CellData,
  style: CellStyle,
  formulaSide: PaddingSide | undefined,
): PaddingSide | undefined {
  // Rich text reads as its text, so it pads like a string.
  const primitive = getCellPrimitiveValue(value);
  if (typeof primitive === "string") return "left";
  if (typeof primitive === "number" || primitive instanceof Date) return "right";
  if (!isFormulaCell(value) || primitive != null) return undefined;
  if (formulaSide) return formulaSide;
  if (style.numFmt === "@") return "left";
  return "right";
}

/**
 * Adds the padding as an indent on the side the cell is aligned to. An alignment the style already
 * sets wins: an explicit `indent` (even `0`), a centred, filled or justified cell, or rotated text
 * stays as it is.
 */
export function withCellPadding(
  style: CellStyle,
  padding: CellPadding | undefined,
  value: CellData,
  formulaSide?: PaddingSide,
): CellStyle {
  if (!padding) return style;
  const alignment = style.alignment;
  if (alignment?.indent !== undefined || alignment?.textRotation !== undefined) return style;

  const side = alignment?.horizontal ?? generalAlignmentSide(value, style, formulaSide);
  if (side !== "left" && side !== "right") return style;

  return { ...style, alignment: { ...alignment, horizontal: side, indent: padding } };
}

/**
 * Extra auto width, in characters, a column's padded cells need. A column whose fixed style
 * centres its cells or sets its own indent gets none, nor does a formula giving booleans; a column
 * styled per cell may be padded.
 */
export function cellPaddingWidth(
  padding: CellPadding | undefined,
  bodyStyle: CellStyle | undefined,
  formulaSide?: PaddingSide,
) {
  if (!padding || formulaSide === "none") return 0;
  const alignment = bodyStyle?.alignment;
  if (alignment?.indent !== undefined || alignment?.textRotation !== undefined) return 0;
  const horizontal = alignment?.horizontal;
  if (horizontal !== undefined && horizontal !== "left" && horizontal !== "right") return 0;
  return padding * INDENT_WIDTH_PER_LEVEL;
}

/** Width a measured value takes once padded. Booleans and empty cells are never padded. */
export function withPaddingWidth(measured: number, value: CellData, paddingWidth: number) {
  if (paddingWidth === 0 || measured === 0) return measured;
  // Rich text reads as its text, so it pads like a string.
  const primitive = getCellPrimitiveValue(value);
  return typeof primitive === "boolean" ? measured : measured + paddingWidth;
}
