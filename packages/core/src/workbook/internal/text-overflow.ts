import { formulaCell, isFormulaCell, type CellData } from "../../cell-data";
import { isRichText } from "../../rich-text";
import { clipRichText } from "../../ooxml/cells";
import type { ResolvedColumn } from "../../planner/rows";
import { clipCellText, EXCEL_MAX_CELL_TEXT, type TextOverflowPolicy } from "./limits";

/**
 * With `textOverflow: "truncate"`, text is cut where it is resolved, so row heights, column widths
 * and the written cell all see the same string. Otherwise the values come back as they are.
 */
export function clipCellDataText(
  values: CellData[],
  textOverflow: TextOverflowPolicy | undefined,
): CellData[] {
  if (textOverflow !== "truncate") return values;

  let clipped: CellData[] | undefined;
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index]!;
    let next = value;
    if (typeof value === "string") {
      next = clipCellText(value);
    } else if (isRichText(value)) {
      next = clipRichText(value);
    } else if (isFormulaCell(value) && typeof value.value === "string") {
      const text = clipCellText(value.value);
      if (text !== value.value) next = formulaCell(value.formula, text);
    }
    if (next !== value) {
      clipped ??= values.slice();
      clipped[index] = next;
    }
  }

  return clipped ?? values;
}

/**
 * Cuts column and group headers of a report table. A native Excel table is left alone: its headers
 * name its columns, so they are never cut.
 */
export function clipColumnHeaders<T extends object>(
  columns: ResolvedColumn<T>[],
  textOverflow: TextOverflowPolicy | undefined,
): ResolvedColumn<T>[] {
  if (textOverflow !== "truncate") return columns;

  const tooLong = (text: string) => text.length > EXCEL_MAX_CELL_TEXT;
  if (
    !columns.some(
      (column) =>
        tooLong(column.headerLabel) || column.groupPath.some((group) => tooLong(group.headerLabel)),
    )
  ) {
    return columns;
  }

  return columns.map((column) => ({
    ...column,
    headerLabel: clipCellText(column.headerLabel),
    groupPath: column.groupPath.map((group) => ({
      ...group,
      headerLabel: clipCellText(group.headerLabel),
    })),
  }));
}
