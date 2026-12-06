import { toCellRef } from "../ooxml/cells";

/** `$B$3`: a cell reference that stays put when copied. Rows and columns are 0-based. */
export function absoluteCellRef(row: number, column: number) {
  const match = /^([A-Z]+)(\d+)$/.exec(toCellRef(row, column))!;
  return `$${match[1]}$${match[2]}`;
}

/** `'Sheet'!$B$3:$B$9`, with the sheet name quoted as Excel writes it in formulas. */
export function qualifySheetRange(worksheetName: string, from: string, to?: string) {
  const sheet = `'${worksheetName.replaceAll("'", "''")}'`;
  return to && to !== from ? `${sheet}!${from}:${to}` : `${sheet}!${from}`;
}
