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
  if (typeof value !== "string") return false;
  const len = value.length;
  if (len === 0 || len > 255) return false;
  // Fast reject strings that cannot start a numeric-text match (letters, symbols, etc.).
  const first = value.charCodeAt(0);
  if (first > 57 && first < 160) return false;
  if (first > 32 && first < 40) return false;
  if (first === 41 || first === 42 || first === 47) return false;
  return NUMERIC_TEXT.test(value);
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
 * The ranges of a placed table's body that hold text that looks like numbers: one per run of
 * adjacent such columns. `bodyStartRow` is the 0-based sheet row of the first body row. For a
 * grouped table, `recordRanges` (1-based body rows) keeps the label and subtotal rows out.
 */
export function numericTextRanges(params: {
  columns: ReadonlyArray<{ id: string }>;
  numericTextColumns: ReadonlySet<string> | undefined;
  bodyStartRow: number;
  bodyRowCount: number;
  columnOffset: number;
  recordRanges?: ReadonlyArray<readonly [number, number]>;
}) {
  if (!params.numericTextColumns?.size || params.bodyRowCount <= 0) return [];
  const runs: Array<[number, number]> = [];
  params.columns.forEach((column, index) => {
    if (!params.numericTextColumns!.has(column.id)) return;
    const last = runs.at(-1);
    if (last && last[1] === index - 1) last[1] = index;
    else runs.push([index, index]);
  });
  const rows = params.recordRanges ?? [[1, params.bodyRowCount] as const];
  return runs.flatMap(([first, last]) =>
    rows.map(
      ([start, end]) =>
        `${toCellRef(params.bodyStartRow + start - 1, params.columnOffset + first)}:${toCellRef(params.bodyStartRow + end - 1, params.columnOffset + last)}`,
    ),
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
