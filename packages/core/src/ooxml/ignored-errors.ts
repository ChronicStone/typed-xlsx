import type { CellData } from "../cell-data";
import { toCellRef } from "./cells";
import { xmlElement, xmlSelfClosing } from "./xml";

/**
 * Text Excel reads as a number, which gets its "number stored as text" warning: digits with an
 * optional sign, separators, decimals, exponent or percent, such as a postcode, a SKU or an IBAN's
 * digits. A false match only silences a warning Excel would not show.
 */
const NUMERIC_TEXT = /^\s*[-+(]?\s*(?:\d[\d\s., ']*|[.,]\d[\d\s]*)(?:[eE][-+]?\d+)?\s*[%)]?\s*$/;

export function isNumericText(value: CellData) {
  return typeof value === "string" && value.length <= 255 && NUMERIC_TEXT.test(value);
}

/** Records columns whose text cells look like numbers, unless the column keeps the warning. */
export function trackNumericText(
  columns: ReadonlyArray<{ id: string; errorIndicator?: boolean }>,
  valuesByColumn: ReadonlyArray<readonly CellData[] | undefined>,
  numericTextColumns: Set<string>,
) {
  for (let index = 0; index < columns.length; index += 1) {
    const column = columns[index]!;
    if (column.errorIndicator || numericTextColumns.has(column.id)) continue;
    const values = valuesByColumn[index];
    if (values?.some(isNumericText)) numericTextColumns.add(column.id);
  }
}

/**
 * One range per column, over a placed table's body rows: the columns whose text looks like
 * numbers. `bodyStartRow` is the 0-based sheet row of the first body row.
 */
export function numericTextRanges(params: {
  columns: ReadonlyArray<{ id: string }>;
  numericTextColumns: ReadonlySet<string> | undefined;
  bodyStartRow: number;
  bodyRowCount: number;
  columnOffset: number;
}) {
  if (!params.numericTextColumns?.size || params.bodyRowCount <= 0) return [];
  const lastRow = params.bodyStartRow + params.bodyRowCount - 1;
  return params.columns.flatMap((column, index) =>
    params.numericTextColumns!.has(column.id)
      ? [
          `${toCellRef(params.bodyStartRow, params.columnOffset + index)}:${toCellRef(lastRow, params.columnOffset + index)}`,
        ]
      : [],
  );
}

/** The sheet's `<ignoredErrors>`: after the print setup, before `<drawing>` (CT_Worksheet order). */
export function writeWorksheetIgnoredErrors(ranges: readonly string[]) {
  if (ranges.length === 0) return "";
  return xmlElement(
    "ignoredErrors",
    undefined,
    xmlSelfClosing("ignoredError", { sqref: ranges.join(" "), numberStoredAsText: 1 }),
  );
}
