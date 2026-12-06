import { groupSummaryRows } from "./summaries";
import type { PlannedMergeRange } from "../../planner/rows";
import type { SheetLayoutOptions, SheetViewOptions } from "../types";
import type { PlannedSummaryCell } from "../types";
import { buildReportChrome } from "./report-chrome";
import type { RichText } from "../../rich-text";

export interface LayoutTableLike {
  autoFilter: boolean;
  excelTable?: { totalsRow?: boolean };
  title?: string | RichText;
  render?: { groupHeaders?: boolean };
  planner: {
    columns: Array<{ id: string; groupPath?: Array<{ id: string; headerLabel: string }> }>;
    merges: PlannedMergeRange[];
    /** Only the body row count is read. */
    rows: { length: number };
    stats: {
      columnWidths: Map<string, number>;
    };
  };
  summaries: PlannedSummaryCell[];
}

export interface PositionedTable<TTable extends LayoutTableLike> {
  table: TTable;
  rowOffset: number;
  columnOffset: number;
  width: number;
  height: number;
}

export interface PositionedMergeRange {
  startRow: number;
  endRow: number;
  startCol: number;
  endCol: number;
}

/**
 * Body rows a table takes on the sheet. An Excel table needs at least one body row: with no
 * rows it keeps one blank row, or Excel repairs the file and LibreOffice drops the table.
 */
export function tableBodyRowCount(table: { excelTable?: unknown }, rowCount: number) {
  return table.excelTable && rowCount === 0 ? 1 : rowCount;
}

export function getTableHeight(table: LayoutTableLike) {
  const reportChrome = table.excelTable
    ? undefined
    : buildReportChrome({
        columns: table.planner.columns.map((column) => ({ groupPath: column.groupPath ?? [] })),
        title: table.title,
        render: table.render,
      });

  return (
    (reportChrome?.headerHeight ?? 1) +
    tableBodyRowCount(table, table.planner.rows.length) +
    groupSummaryRows(table.summaries).length +
    (table.excelTable?.totalsRow ? 1 : 0)
  );
}

export function layoutTables<TTable extends LayoutTableLike>(params: {
  layout?: SheetLayoutOptions;
  tables: TTable[];
}) {
  const tablesPerRow = Math.max(params.layout?.tablesPerRow ?? 1, 1);
  const columnGap = Math.max(params.layout?.tableColumnGap ?? 1, 0);
  const rowGap = Math.max(params.layout?.tableRowGap ?? 1, 0);
  const positioned: PositionedTable<TTable>[] = [];

  let rowOffset = 0;

  for (let index = 0; index < params.tables.length; index += tablesPerRow) {
    const chunk = params.tables.slice(index, index + tablesPerRow);
    let columnOffset = 0;
    let maxChunkHeight = 0;

    for (const table of chunk) {
      const width = table.planner.columns.length;
      const height = getTableHeight(table);
      positioned.push({
        table,
        rowOffset,
        columnOffset,
        width,
        height,
      });

      columnOffset += width + columnGap;
      maxChunkHeight = Math.max(maxChunkHeight, height);
    }

    rowOffset += maxChunkHeight + rowGap;
  }

  return positioned;
}

export function positionTableMerges<TTable extends LayoutTableLike>(
  positioned: PositionedTable<TTable>,
) {
  const reportChrome = positioned.table.excelTable
    ? undefined
    : buildReportChrome({
        columns: positioned.table.planner.columns.map((column) => ({
          groupPath: column.groupPath ?? [],
        })),
        title: positioned.table.title,
        render: positioned.table.render,
      });

  return positioned.table.planner.merges.map((merge) => ({
    startRow: positioned.rowOffset + (reportChrome?.bodyRowOffset ?? 1) + merge.startRow,
    endRow: positioned.rowOffset + (reportChrome?.bodyRowOffset ?? 1) + merge.endRow,
    startCol: positioned.columnOffset + merge.startCol,
    endCol: positioned.columnOffset + merge.endCol,
  })) satisfies PositionedMergeRange[];
}

/**
 * Row outlines apply to whole sheet rows: a table grouping its rows or sub-rows would fold the rows
 * of a table beside it too. Such a table must have its sheet rows to itself.
 */
export function assertSubRowGroupsOwnTheirRows<TTable extends LayoutTableLike>(
  sheetName: string,
  positionedTables: PositionedTable<TTable>[],
  tableIdOf: (table: TTable) => string,
  /** What the table folds ("groups its sub-rows"), or `false` when it folds nothing. */
  foldsRows: (table: TTable) => string | false,
) {
  for (const grouped of positionedTables) {
    const folds = foldsRows(grouped.table);
    if (!folds) continue;
    const neighbour = positionedTables.find(
      (other) =>
        other !== grouped &&
        other.rowOffset < grouped.rowOffset + grouped.height &&
        grouped.rowOffset < other.rowOffset + other.height,
    );
    if (neighbour) {
      throw new Error(
        `Table '${tableIdOf(grouped.table)}' on sheet '${sheetName}' ${folds}, but table '${tableIdOf(neighbour.table)}' sits beside it on the same rows. Excel folds whole sheet rows, so it would hide that table's rows too. Stack the tables (tablesPerRow: 1) or put them on separate sheets.`,
      );
    }
  }
}

/** Rows from the top of the sheet to the bottom of the header of the first row of tables. */
function headerBottom(positioned: PositionedTable<LayoutTableLike>[]) {
  const first = positioned[0];
  if (!first) return 0;
  let bottom = 0;
  for (const entry of positioned) {
    if (entry.rowOffset !== first.rowOffset) continue;
    const headerHeight = entry.table.excelTable
      ? 1
      : buildReportChrome({
          columns: entry.table.planner.columns.map((column) => ({
            groupPath: column.groupPath ?? [],
          })),
          title: entry.table.title,
          render: entry.table.render,
        }).headerHeight;
    bottom = Math.max(bottom, entry.rowOffset + headerHeight);
  }
  return bottom;
}

/** The sheet view with `freezePane.rows: "header"` resolved to a row count. */
export function resolveSheetViewFreezePane(
  view: SheetViewOptions | undefined,
  positioned: PositionedTable<LayoutTableLike>[],
): SheetViewOptions | undefined {
  if (view?.freezePane?.rows !== "header") return view;
  return { ...view, freezePane: { ...view.freezePane, rows: headerBottom(positioned) } };
}
