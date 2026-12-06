import {
  formulaCell,
  formulaCellResult,
  isFormulaCell,
  type CellData,
  type FormulaError,
} from "../../cell-data";
import { toExcelSerial } from "../../excel-date";
import type { PlannedHyperlink } from "../../planner/rows";
import { isRichText } from "../../rich-text";
import type { PrimitiveCellValue } from "../../schema/builder";

export type { HyperlinkMode } from "../../schema/builder";

/** Most `<hyperlink>` records Excel reads on one sheet. */
export const EXCEL_MAX_SHEET_HYPERLINKS = 65_530;
/** Longest formula Excel stores, in characters. */
export const EXCEL_MAX_FORMULA_LENGTH = 8_192;
/** Longest text literal inside a formula, and longest link location `HYPERLINK()` reads. */
const EXCEL_MAX_FORMULA_STRING = 255;
/** Longest address of a worksheet hyperlink Excel keeps. */
export const EXCEL_MAX_HYPERLINK_TARGET = 2_079;

/** Counts the `<hyperlink>` records written to one sheet, across its tables. */
export interface SheetHyperlinkBudget {
  records: number;
}

export function createSheetHyperlinkBudget(): SheetHyperlinkBudget {
  return { records: 0 };
}

const formatCount = (value: number) => value.toLocaleString("en-US");

/**
 * Whether a link is written as a `<hyperlink>` record or as a `HYPERLINK()` formula cell, and counts
 * the records. `"auto"` writes records until the sheet holds Excel's maximum, then formulas.
 */
export function routeHyperlink(
  budget: SheetHyperlinkBudget,
  hyperlink: PlannedHyperlink,
  sheetName: string,
  columnId: string,
  dataRow?: number,
): "link" | "formula" {
  const mode = hyperlink.as ?? "auto";
  const where = `Sheet '${sheetName}', column '${columnId}'${dataRow === undefined ? "" : `, data row ${dataRow}`}`;
  const length = hyperlink.target.length;
  if (length > EXCEL_MAX_HYPERLINK_TARGET) {
    throw new Error(
      `${where}: the hyperlink target has ${formatCount(length)} characters; Excel allows ${formatCount(EXCEL_MAX_HYPERLINK_TARGET)}. Shorten the URL.`,
    );
  }
  // HYPERLINK() returns #VALUE! for a link location over 255 characters, so a longer target is
  // only written as a worksheet hyperlink.
  const fitsFormula = length <= EXCEL_MAX_FORMULA_STRING;
  if (mode === "formula" && !fitsFormula) {
    throw new Error(
      `${where}: the hyperlink target has ${formatCount(length)} characters; HYPERLINK() reads at most ${EXCEL_MAX_FORMULA_STRING} and Excel would show #VALUE!. Use as: "auto" or "link" for this link, which writes a cell hyperlink (up to ${formatCount(EXCEL_MAX_HYPERLINK_TARGET)} characters).`,
    );
  }
  if (mode === "formula") {
    if (hyperlink.tooltip !== undefined) {
      throw new Error(
        `Column '${columnId}' has a hyperlink with as: "formula" and a tooltip. A HYPERLINK() formula cannot show a tooltip: remove the tooltip or use as: "auto" or "link".`,
      );
    }
    return "formula";
  }
  if (budget.records < EXCEL_MAX_SHEET_HYPERLINKS) {
    budget.records += 1;
    return "link";
  }
  if (!fitsFormula) {
    throw new Error(
      `${where}: the sheet already holds ${formatCount(EXCEL_MAX_SHEET_HYPERLINKS)} hyperlinks, Excel's maximum, and this target has ${formatCount(length)} characters, more than the ${EXCEL_MAX_FORMULA_STRING} a HYPERLINK() formula reads. Split the rows across sheets, or shorten the URL.`,
    );
  }
  if (mode === "link") {
    throw new Error(
      `Sheet '${sheetName}' would need more than ${formatCount(EXCEL_MAX_SHEET_HYPERLINKS)} hyperlinks (column '${columnId}'); Excel reads at most ${formatCount(EXCEL_MAX_SHEET_HYPERLINKS)} per sheet. Use as: "auto" to write the rest as HYPERLINK() formulas, or split the rows across sheets.`,
    );
  }
  return "formula";
}

/**
 * A text literal for a formula: quotes doubled, and split with `&` so no literal holds more than
 * Excel's 255 characters. A surrogate pair is never split.
 */
export function formulaStringLiteral(text: string) {
  if (text === "") return '""';
  const parts: string[] = [];
  let part = "";
  let length = 0;
  for (const char of text) {
    // A doubled quote takes two characters of the literal.
    const size = char === '"' ? 2 : char.length;
    if (length + size > EXCEL_MAX_FORMULA_STRING) {
      parts.push(`"${part}"`);
      part = "";
      length = 0;
    }
    part += char === '"' ? '""' : char;
    length += size;
  }
  parts.push(`"${part}"`);
  return parts.join("&");
}

function toFormulaNumber(value: number) {
  // Excel reads exponents written with an upper-case E.
  return String(value).toUpperCase();
}

/**
 * The cell a link becomes past Excel's record limit: `HYPERLINK("<target>", <display>)`, with the
 * displayed value cached so readers that do not recalculate show it.
 */
export function hyperlinkFormulaCell(target: string, value: CellData, columnId: string) {
  let display: string;
  let cached: PrimitiveCellValue | FormulaError;
  if (isFormulaCell(value)) {
    display = value.formula;
    // HYPERLINK() shows its second argument, so it keeps the wrapped formula's stored result,
    // an error such as #DIV/0! included.
    cached = formulaCellResult(value);
  } else if (isRichText(value)) {
    display = formulaStringLiteral(value.text);
    cached = value.text;
  } else {
    const primitive = value as unknown;
    switch (typeof primitive) {
      case "string":
        display = formulaStringLiteral(primitive);
        cached = primitive;
        break;
      case "number":
        display = toFormulaNumber(primitive);
        cached = primitive;
        break;
      case "bigint": {
        const asNumber = Number(primitive);
        cached = Number.isSafeInteger(asNumber) ? asNumber : primitive.toString();
        display =
          typeof cached === "number" ? toFormulaNumber(cached) : formulaStringLiteral(cached);
        break;
      }
      case "boolean":
        display = primitive ? "TRUE" : "FALSE";
        cached = primitive;
        break;
      default:
        if (primitive instanceof Date) {
          display = toFormulaNumber(toExcelSerial(primitive));
          cached = primitive;
        } else {
          display = '""';
          cached = "";
        }
    }
  }

  const formula = `HYPERLINK(${formulaStringLiteral(target)},${display})`;
  if (formula.length > EXCEL_MAX_FORMULA_LENGTH) {
    throw new Error(
      `Column '${columnId}' has a hyperlink whose HYPERLINK() formula would be ${formatCount(formula.length)} characters; Excel allows ${formatCount(EXCEL_MAX_FORMULA_LENGTH)}. Shorten the target or the cell text, or keep the sheet under ${formatCount(EXCEL_MAX_SHEET_HYPERLINKS)} links.`,
    );
  }
  return formulaCell(formula, cached);
}
