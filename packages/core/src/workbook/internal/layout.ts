import { groupSummaryRows } from "./summaries";
import type { PlannedMergeRange } from "../../planner/rows";
import type { SheetLayoutOptions, SheetViewOptions } from "../types";
import type { PlannedSummaryCell } from "../types";
import { buildReportChrome } from "./report-chrome";
import type { RichText } from "../../rich-text";
import type { BlockPlan } from "../../block/plan";
import { COLUMN_WIDTH_PADDING } from "../../ooxml/worksheet-parts";
import {
  blockColumnCount,
  defaultBlockPartStyles,
  layoutBlockGrid,
  spreadBlockGrid,
  type BlockGrid,
} from "../../block/grid";

export interface LayoutTableLike {
  compiledBody?: { rowCount: number };
  /** The table's id: `id` in buffered plans, `tableId` in stream ones. */
  id?: string;
  tableId?: string;
  autoFilter: boolean;
  excelTable?: { totalsRow?: boolean };
  title?: string | RichText;
  render?: { groupHeaders?: boolean };
  planner: {
    columns: Array<{
      id: string;
      groupPath?: Array<{ id: string; headerLabel: string }>;
      hidden?: boolean;
    }>;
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

export function physicalRowCount(table: LayoutTableLike) {
  return table.compiledBody?.rowCount ?? table.planner.rows.length;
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
    tableBodyRowCount(table, physicalRowCount(table)) +
    groupSummaryRows(table.summaries).length +
    (table.excelTable?.totalsRow ? 1 : 0)
  );
}

export interface PositionedBlock {
  block: BlockPlan;
  grid: BlockGrid;
  rowOffset: number;
  columnOffset: number;
  width: number;
  height: number;
}

export interface SheetLayout<TTable extends LayoutTableLike> {
  /** In declaration order, so the first entry is the sheet's first table. */
  tables: PositionedTable<TTable>[];
  blocks: PositionedBlock[];
}

export interface SheetLayoutParams<TTable extends LayoutTableLike> {
  layout?: SheetLayoutOptions;
  tables: TTable[];
  blocks?: readonly BlockPlan[];
  /** Width of a table column as the sheet writes it. Defaults to its measured width. */
  columnWidth?: (table: TTable, columnIndex: number) => number;
}

type TableItem<TTable> = { kind: "table"; table: TTable; id?: string; width: number };
type BlockItem = { kind: "block"; block: BlockPlan; id: string; width: number };
type LayoutItem<TTable> = TableItem<TTable> | BlockItem;

interface LayoutBand<TTable> {
  items: Array<LayoutItem<TTable>>;
  /** A band added above or below an item starts at that item's column. */
  anchor?: LayoutItem<TTable>;
}

function defaultColumnWidth(table: LayoutTableLike, columnIndex: number) {
  const column = table.planner.columns[columnIndex]!;
  return table.planner.stats.columnWidths.get(column.id) ?? 8;
}

/**
 * Lays tables and blocks out on the sheet. Tables and blocks without a `place` flow in declaration
 * order, `tablesPerRow` to a band of rows. A block placed `above` or `below` an item gets a band of
 * its own right above or below the item's band, starting at the item's column; `leftOf` and
 * `rightOf` put it in the item's band, beside it. Column positions come first, so blocks can be
 * laid out on the widths of the table columns they sit over; their heights then set the rows.
 */
export function layoutSheet<TTable extends LayoutTableLike>(
  params: SheetLayoutParams<TTable>,
): SheetLayout<TTable> {
  const tablesPerRow = Math.max(params.layout?.tablesPerRow ?? 1, 1);
  const columnGap = Math.max(params.layout?.tableColumnGap ?? 1, 0);
  const rowGap = Math.max(params.layout?.tableRowGap ?? 1, 0);
  const blocks = params.blocks ?? [];
  const tableId = (table: TTable) => table.id ?? table.tableId;

  const tableItems: Array<TableItem<TTable>> = params.tables.map((table) => ({
    kind: "table",
    table,
    id: tableId(table),
    width: table.planner.columns.length,
  }));
  const blockItems = new Map<BlockPlan, BlockItem>(
    blocks.map((block) => [block, { kind: "block", block, id: block.id, width: 0 }]),
  );
  const flow: Array<LayoutItem<TTable>> = [];
  const flowBlocks = blocks.filter((block) => !block.place);
  for (let index = 0; index <= tableItems.length; index += 1) {
    for (const block of flowBlocks) {
      if (block.tablesBefore === index) flow.push(blockItems.get(block)!);
    }
    if (index < tableItems.length) flow.push(tableItems[index]!);
  }

  const bands: Array<LayoutBand<TTable>> = [];
  for (let index = 0; index < flow.length; index += tablesPerRow) {
    bands.push({ items: flow.slice(index, index + tablesPerRow) });
  }
  const byId = new Map<string, LayoutItem<TTable>>();
  for (const item of [...tableItems, ...blockItems.values()]) {
    if (item.id !== undefined && !byId.has(item.id)) byId.set(item.id, item);
  }
  const bandOf = (item: LayoutItem<TTable>) => bands.find((band) => band.items.includes(item))!;
  const lastBelow = new Map<LayoutBand<TTable>, LayoutBand<TTable>>();
  const lastBeside = new Map<LayoutItem<TTable>, LayoutItem<TTable>>();

  for (const block of blocks) {
    if (!block.place) continue;
    const item = blockItems.get(block)!;
    const target = byId.get(block.place.target);
    if (!target) {
      throw new Error(
        `Block "${block.id}": place.${block.place.side} names "${block.place.target}", which is not a table or block of this sheet.`,
      );
    }
    const targetBand = bandOf(target);
    switch (block.place.side) {
      case "above":
        bands.splice(bands.indexOf(targetBand), 0, { items: [item], anchor: target });
        break;
      case "below": {
        const after = lastBelow.get(targetBand) ?? targetBand;
        const band = { items: [item], anchor: target };
        bands.splice(bands.indexOf(after) + 1, 0, band);
        lastBelow.set(targetBand, band);
        break;
      }
      case "rightOf": {
        const after = lastBeside.get(target) ?? target;
        targetBand.items.splice(targetBand.items.indexOf(after) + 1, 0, item);
        lastBeside.set(target, item);
        break;
      }
      case "leftOf":
        targetBand.items.splice(targetBand.items.indexOf(target), 0, item);
        break;
    }
  }

  // Widths: a block above or below an item spans it.
  const widthOf = (item: LayoutItem<TTable>): number => {
    if (item.kind === "table" || item.width > 0) return item.width;
    const place = item.block.place;
    const target =
      place && (place.side === "above" || place.side === "below")
        ? byId.get(place.target)
        : undefined;
    item.width = blockColumnCount(item.block, target ? widthOf(target) : undefined);
    return item.width;
  };

  // Columns, band by band; an anchored band follows its anchor's column.
  const columns = new Map<LayoutItem<TTable>, number>();
  const placeBand = (band: LayoutBand<TTable>) => {
    if (columns.has(band.items[0]!)) return;
    let column = band.anchor ? columnOf(band.anchor) : 0;
    for (const item of band.items) {
      columns.set(item, column);
      column += widthOf(item) + columnGap;
    }
  };
  const columnOf = (item: LayoutItem<TTable>): number => {
    if (!columns.has(item)) placeBand(bandOf(item));
    return columns.get(item)!;
  };
  bands.forEach(placeBand);

  // A sheet column is hidden only when every table that uses it hides it.
  let hidden = new Map<number, boolean>();
  const findHidden = () => {
    hidden = new Map();
    for (const item of tableItems) {
      const start = columnOf(item);
      item.table.planner.columns.forEach((column, index) => {
        hidden.set(start + index, (hidden.get(start + index) ?? true) && column.hidden === true);
      });
    }
  };
  const isHidden = (column: number) => hidden.get(column) === true;
  /** Visible sheet columns of `[start, start + width)`. */
  const visibleIn = (start: number, width: number) => {
    const visible: number[] = [];
    for (let column = start; column < start + width; column += 1) {
      if (!isHidden(column)) visible.push(column);
    }
    return visible;
  };
  /** Sheet columns from `start` that hold `count` visible ones. */
  const spanOfVisible = (start: number, count: number) => {
    let width = 0;
    for (let seen = 0; seen < count; width += 1) {
      if (!isHidden(start + width)) seen += 1;
    }
    return width;
  };

  // Blocks write in visible columns only: a KPI or field in a hidden column would not show. A
  // block's column count (its content's, its `width`, or the visible columns of the item it sits
  // above or below) counts visible columns, so its sheet width also takes the hidden ones among
  // them. A wider block moves the items after it in its band, which can move hidden columns:
  // widths are settled again until they stop changing.
  for (let pass = 0; pass < 8; pass += 1) {
    findHidden();
    let changed = false;
    for (const item of blockItems.values()) {
      const place = item.block.place;
      const target =
        place && (place.side === "above" || place.side === "below")
          ? byId.get(place.target)
          : undefined;
      let count: number;
      if (target) {
        const targetVisible = visibleIn(columnOf(target), widthOf(target)).length;
        if (targetVisible === 0) {
          throw new Error(
            `Block "${item.id}" is placed ${place!.side} ${describeItem(target)}, whose columns are all hidden, so it has no visible column to write in. Show one of those columns, or place the block elsewhere.`,
          );
        }
        count = blockColumnCount(item.block, targetVisible);
      } else {
        count = blockColumnCount(item.block, undefined);
      }
      const width = spanOfVisible(columnOf(item), count);
      if (width !== item.width) {
        item.width = width;
        changed = true;
      }
    }
    if (!changed) break;
    columns.clear();
    bands.forEach(placeBand);
  }
  findHidden();

  // Widths of the sheet columns tables use, which blocks lay their tiles out on.
  const columnWidth = params.columnWidth ?? defaultColumnWidth;
  const sheetWidths = new Map<number, number>();
  for (const item of tableItems) {
    const start = columnOf(item);
    for (let index = 0; index < item.width; index += 1) {
      // As Excel shows it: the written width adds padding to the measured one.
      const width = columnWidth(item.table, index) + COLUMN_WIDTH_PADDING;
      sheetWidths.set(start + index, Math.max(sheetWidths.get(start + index) ?? 0, width));
    }
  }

  const grids = new Map<LayoutItem<TTable>, BlockGrid>();
  for (const item of blockItems.values()) {
    const start = columnOf(item);
    const visible = visibleIn(start, item.width);
    const grid = layoutBlockGrid(
      item.block,
      visible.length,
      (index) => sheetWidths.get(visible[index]!),
      item.block.partStyles ?? defaultBlockPartStyles(),
    );
    const spread = spreadBlockGrid(
      grid,
      visible.map((column) => column - start),
    );
    grids.set(item, spread);
  }
  const heightOf = (item: LayoutItem<TTable>) =>
    item.kind === "table" ? getTableHeight(item.table) : grids.get(item)!.height;

  const rows = new Map<LayoutItem<TTable>, number>();
  let rowOffset = 0;
  for (const band of bands) {
    let height = 0;
    for (const item of band.items) {
      rows.set(item, rowOffset);
      height = Math.max(height, heightOf(item));
    }
    rowOffset += height + rowGap;
  }

  return {
    tables: tableItems.map((item) => ({
      table: item.table,
      rowOffset: rows.get(item)!,
      columnOffset: columnOf(item),
      width: item.width,
      height: heightOf(item),
    })),
    blocks: blocks.map((block) => {
      const item = blockItems.get(block)!;
      const grid = grids.get(item)!;
      return {
        block,
        grid,
        rowOffset: rows.get(item)!,
        columnOffset: columnOf(item),
        width: grid.width,
        height: grid.height,
      };
    }),
  };
}

function describeItem<TTable>(item: LayoutItem<TTable>) {
  return item.kind === "table" ? `table '${item.id}'` : `block "${item.id}"`;
}

export function layoutTables<TTable extends LayoutTableLike>(params: SheetLayoutParams<TTable>) {
  return layoutSheet(params).tables;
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
  positionedBlocks: readonly PositionedBlock[] = [],
) {
  const others = [
    ...positionedTables.map((entry) => ({ entry, label: `table '${tableIdOf(entry.table)}'` })),
    ...positionedBlocks.map((entry) => ({ entry, label: `block '${entry.block.id}'` })),
  ];
  for (const grouped of positionedTables) {
    const folds = foldsRows(grouped.table);
    if (!folds) continue;
    const neighbour = others.find(
      ({ entry: other }) =>
        other !== grouped &&
        other.rowOffset < grouped.rowOffset + grouped.height &&
        grouped.rowOffset < other.rowOffset + other.height,
    );
    if (neighbour) {
      throw new Error(
        `Table '${tableIdOf(grouped.table)}' on sheet '${sheetName}' ${folds}, but ${neighbour.label} sits beside it on the same rows. Excel folds whole sheet rows, so it would hide that ${neighbour.label.split(" ")[0]}'s rows too. Stack them (tablesPerRow: 1, or place the block above or below) or put them on separate sheets.`,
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
