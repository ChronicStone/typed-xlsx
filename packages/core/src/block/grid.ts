import { measurePrimitiveValue, MAX_ROW_HEIGHT } from "../planner/metrics";
import { isRichText, type RichText } from "../rich-text";
import type { PrimitiveCellValue } from "../schema/builder";
import type { CellStyle } from "../styles/types";
import { blockDisplayValue, type BlockPlan } from "./plan";
import { resolveBlockPartStyles } from "./styles";

/** Part styles of a block whose theme is not resolved yet: the default theme. */
export function defaultBlockPartStyles() {
  return resolveBlockPartStyles({});
}

/** The parts of a block, each styled by its theme slot. */
export type BlockPart =
  | "title"
  | "subtitle"
  | "fieldLabel"
  | "fieldValue"
  | "kpiLabel"
  | "kpiValue";

export type BlockPartStyles = Record<BlockPart, CellStyle>;

/** A cell of a block, `span` columns wide (merged when more than one). Rows and columns are 0-based. */
export interface BlockGridCell {
  row: number;
  col: number;
  span: number;
  part: BlockPart;
  /** Index of the field or KPI. */
  index: number;
}

/** A block laid out on its own rows and columns, before it is placed on the sheet. */
export interface BlockGrid {
  width: number;
  height: number;
  /** Height of each row, in points. */
  rowHeights: number[];
  cells: BlockGridCell[];
  /** Widths of the columns no table uses, which the block sizes itself. By block column. */
  ownedWidths: Map<number, number>;
  /** The logo sits on the first row, in the first visible column (`col`, 0 by default). */
  logo?: { widthPx: number; heightPx: number; col?: number };
}

/**
 * Puts a grid laid out on a block's visible columns onto its sheet columns: `columns[i]` is the
 * block column (from its first, hidden ones included) of visible column `i`. A cell starts on a
 * visible column; one that spans several is merged over the hidden columns between them.
 */
export function spreadBlockGrid(grid: BlockGrid, columns: readonly number[]): BlockGrid {
  const at = (index: number) => columns[index]!;
  return {
    ...grid,
    width: at(columns.length - 1) + 1,
    cells: grid.cells.map((cell) =>
      cell.span === 0
        ? { ...cell, col: at(cell.col) }
        : { ...cell, col: at(cell.col), span: at(cell.col + cell.span - 1) - at(cell.col) + 1 },
    ),
    ownedWidths: new Map([...grid.ownedWidths].map(([column, width]) => [at(column), width])),
    ...(grid.logo ? { logo: { ...grid.logo, col: at(0) } } : {}),
  };
}

const BASE_FONT_SIZE = 11;
/** Characters the indent and the cell edges take. */
const TEXT_PADDING = 2;
const MIN_OWNED_WIDTH = 10;
const MAX_OWNED_WIDTH = 60;
/** Widest a title or subtitle makes the columns a block owns, in characters. */
const MAX_TEXT_WIDTH = 60;
const POINTS_PER_PIXEL = 0.75;

function fontSize(style: CellStyle) {
  return style.font?.size ?? BASE_FONT_SIZE;
}

function lineHeight(style: CellStyle) {
  return Math.ceil(fontSize(style) * 1.35) + 2;
}

function textOf(value: string | RichText) {
  return isRichText(value) ? value.text : value;
}

/** Width in characters of the default font that a value takes in a part's style. */
function measure(value: PrimitiveCellValue, style: CellStyle, format?: string) {
  const numFmt = format ?? style.numFmt ?? undefined;
  const measured = measurePrimitiveValue(value, numFmt);
  // Excel's General format shows a number in at most 11 characters.
  const chars =
    typeof value === "number" && numFmt === undefined ? Math.min(measured, 11) : measured;
  const scale = (fontSize(style) / BASE_FONT_SIZE) * (style.font?.bold ? 1.1 : 1);
  return Math.ceil(chars * scale) + TEXT_PADDING;
}

function lineCount(text: string, style: CellStyle, width: number) {
  return text
    .split("\n")
    .reduce((count, line) => count + Math.max(1, Math.ceil(measure(line, style) / width)), 0);
}

function rowHeight(style: CellStyle, lines: number, padding: number) {
  return Math.min(MAX_ROW_HEIGHT, lines * lineHeight(style) + padding);
}

/** The value a KPI shows, for measuring: its own, or the one computed for it. */
export function kpiDisplayValue(block: BlockPlan, index: number): PrimitiveCellValue {
  return blockDisplayValue(block, "kpis", index);
}

/**
 * Columns a block takes. Above or below a table or block it spans the target; otherwise as many
 * as its content needs: label and value for fields, one per KPI up to `kpisPerRow` (default 4).
 */
export function blockColumnCount(block: BlockPlan, targetWidth: number | undefined) {
  if (block.width !== undefined) return block.width;
  const minimum = block.fields.length > 0 ? 2 : 1;
  if (targetWidth !== undefined) return Math.max(targetWidth, minimum);
  const kpiColumns = Math.min(block.kpis.length, block.kpisPerRow ?? 4);
  return Math.max(minimum, kpiColumns);
}

/**
 * Lays a block out on `width` columns. `columnWidth` gives the width of a column a table uses, or
 * `undefined` for a column only blocks use: those are sized from the block's content, so a block
 * never changes the width of a table's column. KPI tiles span as many columns as their text needs.
 */
export function layoutBlockGrid(
  block: BlockPlan,
  width: number,
  columnWidth: (column: number) => number | undefined,
  styles: BlockPartStyles,
): BlockGrid {
  const shared = Array.from({ length: width }, (_, column) => columnWidth(column));
  const owned = new Map<number, number>();
  const widthOf = (column: number) => shared[column] ?? owned.get(column) ?? MIN_OWNED_WIDTH;
  const spanWidth = (start: number, span: number) => {
    let total = 0;
    for (let column = start; column < start + span; column += 1) total += widthOf(column);
    return total;
  };
  /** Makes the owned columns of a span wide enough for `need`, when the shared ones are not. */
  const require = (start: number, span: number, need: number) => {
    const ownedColumns: number[] = [];
    let sharedWidth = 0;
    for (let column = start; column < start + span; column += 1) {
      if (shared[column] === undefined) ownedColumns.push(column);
      else sharedWidth += shared[column]!;
    }
    if (ownedColumns.length === 0 || sharedWidth >= need) return;
    const each = Math.min(
      MAX_OWNED_WIDTH,
      Math.max(MIN_OWNED_WIDTH, Math.ceil((need - sharedWidth) / ownedColumns.length)),
    );
    for (const column of ownedColumns) owned.set(column, Math.max(owned.get(column) ?? 0, each));
  };
  /** Columns from `start` until they hold `need`, at most up to `end`. */
  const spanFor = (start: number, end: number, need: number) => {
    let span = 0;
    let total = 0;
    while (start + span < end) {
      const column = start + span;
      span += 1;
      if (shared[column] === undefined) return span;
      total += shared[column]!;
      if (total >= need) return span;
    }
    return span;
  };

  const cells: BlockGridCell[] = [];
  const kpiRows: Array<{ label: number; value: number }> = [];
  // Field label and value spans, and KPI tiles, are placed before heights are measured: owned
  // columns get their widths from them.
  const fieldNeeds = {
    label: Math.max(0, ...block.fields.map((field) => measure(field.label, styles.fieldLabel))),
    value: Math.max(
      0,
      ...block.fields.map((field, index) =>
        measure(blockDisplayValue(block, "fields", index), styles.fieldValue, field.format),
      ),
    ),
  };
  const labelSpan =
    block.fields.length > 0 ? Math.min(spanFor(0, width - 1, fieldNeeds.label), width - 1) : 0;
  if (block.fields.length > 0) {
    require(0, labelSpan, fieldNeeds.label);
    require(labelSpan, width - labelSpan, fieldNeeds.value);
  }

  const tiles: Array<{ line: number; col: number; span: number; index: number }> = [];
  let line = 0;
  let column = 0;
  let inLine = 0;
  const newLine = () => {
    line += 1;
    column = 0;
    inLine = 0;
  };
  /** Whether `span` columns from `start` hold `need`: an owned column can be widened to. */
  const holds = (start: number, span: number, need: number) =>
    shared[start + span - 1] === undefined || spanWidth(start, span) >= need;
  block.kpis.forEach((kpi, index) => {
    const need = Math.max(
      measure(kpi.label, styles.kpiLabel),
      measure(kpiDisplayValue(block, index), styles.kpiValue, kpi.format),
    );
    if (block.kpisPerRow !== undefined && inLine >= block.kpisPerRow) newLine();
    let span = spanFor(column, width, need);
    if (inLine > 0 && !holds(column, span, need)) {
      newLine();
      span = spanFor(0, width, need);
    }
    // A tile wider than the whole block takes every column; its value then shrinks to fit.
    require(column, span, need);
    tiles.push({ line, col: column, span, index });
    column += span;
    inLine += 1;
    if (column >= width && index < block.kpis.length - 1) newLine();
  });
  // A line the next tile did not fit on would end with empty columns: its last tile takes them,
  // so every full line reads edge to edge. The last line keeps its tiles at their own width.
  const lastLine = tiles.at(-1)?.line ?? 0;
  tiles.forEach((tile, index) => {
    const next = tiles[index + 1];
    if (tile.line === lastLine || next?.line === tile.line) return;
    tile.span = width - tile.col;
  });

  const totalWidth = () => spanWidth(0, width);
  // A block that only uses its own columns is made wide enough for its title, up to a point.
  if (shared.every((entry) => entry === undefined)) {
    const titleNeed = Math.min(
      MAX_TEXT_WIDTH,
      Math.max(
        block.title !== undefined ? measure(textOf(block.title), styles.title) : 0,
        block.subtitle !== undefined ? measure(textOf(block.subtitle), styles.subtitle) : 0,
      ),
    );
    const missing = titleNeed - totalWidth();
    if (missing > 0) {
      const each = Math.ceil(missing / width);
      for (let index = 0; index < width; index += 1) owned.set(index, widthOf(index) + each);
    }
  }

  const rowHeights: number[] = [];
  let row = 0;
  let logo: BlockGrid["logo"];
  if (block.logo) {
    logo = { widthPx: block.logo.width, heightPx: block.logo.height };
    rowHeights.push(Math.min(MAX_ROW_HEIGHT, Math.ceil(block.logo.height * POINTS_PER_PIXEL) + 8));
    row += 1;
  }
  for (const part of ["title", "subtitle"] as const) {
    const text = block[part];
    if (text === undefined) continue;
    cells.push({ row, col: 0, span: width, part, index: 0 });
    rowHeights.push(
      rowHeight(styles[part], lineCount(textOf(text), styles[part], totalWidth()), 6),
    );
    row += 1;
  }
  block.fields.forEach((field, index) => {
    cells.push({ row, col: 0, span: labelSpan, part: "fieldLabel", index });
    cells.push({ row, col: labelSpan, span: width - labelSpan, part: "fieldValue", index });
    const valueWidth = spanWidth(labelSpan, width - labelSpan);
    const shown = blockDisplayValue(block, "fields", index);
    const lines = typeof shown === "string" ? lineCount(shown, styles.fieldValue, valueWidth) : 1;
    rowHeights.push(rowHeight(styles.fieldValue, Math.max(1, lines), 6));
    row += 1;
  });
  if (tiles.length > 0) {
    // A blank row between the heading lines and the tiles.
    if (row > 0) {
      rowHeights.push(8);
      row += 1;
    }
    const lines = tiles.reduce((max, tile) => Math.max(max, tile.line + 1), 0);
    for (let index = 0; index < lines; index += 1) {
      kpiRows.push({ label: row, value: row + 1 });
      rowHeights.push(rowHeight(styles.kpiLabel, 1, 8), rowHeight(styles.kpiValue, 1, 10));
      row += 2;
    }
    for (const tile of tiles) {
      const rows = kpiRows[tile.line]!;
      cells.push({
        row: rows.label,
        col: tile.col,
        span: tile.span,
        part: "kpiLabel",
        index: tile.index,
      });
      cells.push({
        row: rows.value,
        col: tile.col,
        span: tile.span,
        part: "kpiValue",
        index: tile.index,
      });
    }
  }

  return { width, height: row, rowHeights, cells, ownedWidths: owned, ...(logo ? { logo } : {}) };
}
