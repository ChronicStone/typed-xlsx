import { resolveAccessor } from "../core/accessor";
import { toWallClockValue } from "../time-zone";
import { invokeRowTransform } from "../planner/cells";
import type { ResolvedColumn } from "../planner/rows";
import type { SchemaContext } from "../schema/builder";
import type { CellData } from "../cell-data";
import type { CellStyle } from "../styles/types";
import type { PlannedSummaryCell } from "../workbook/types";
import type { WorksheetRowOutline } from "../ooxml/worksheet-parts";
import type { SubRowGroups } from "../ooxml/worksheet-parts";
import type { AnyRowGroupLevel } from "./types";

/** Excel folds rows in at most 7 outline levels. */
export const EXCEL_MAX_OUTLINE_LEVELS = 7;

/** One group of rows: its label row, its records, and its subtotal rows. */
export interface PlannedRowGroup {
  /** 0 for the first `groupBy` entry. */
  level: number;
  key: unknown;
  label: string;
  /** Text of the group's subtotal rows' label cells, from the level's `subtotalLabel`. */
  subtotalLabel?: string;
  /** Records in the group. */
  count: number;
  /** First and last body row (0-based) between the label row and the first subtotal row. */
  contentStart: number;
  contentEnd: number;
  /** `s.cell()` reducers run over the group's records. Set when the level has subtotals. */
  summaries?: PlannedSummaryCell[];
  /** A deeper level writes subtotal rows inside this group's range. */
  holdsSubtotals: boolean;
}

/** A body row the grouping adds: a group's label row or one of its subtotal rows. */
export interface PlannedGroupRow {
  kind: "header" | "subtotal";
  group: PlannedRowGroup;
  /** Which summary row of the schema a subtotal row repeats. */
  summaryIndex?: number;
}

/** What the planner inserts before a record (or after the last one). */
export interface RowGroupMarker {
  kind: "header" | "end" | "subtotal";
  group: PlannedRowGroup;
  summaryIndex?: number;
}

/** How a grouped table's rows are laid out, read by the planner. */
export interface RowGroupLayout {
  levels: number;
  /** `collapsed` of each level. */
  collapsed: boolean[];
  subRows?: SubRowGroups;
  markersBefore: Array<RowGroupMarker[] | undefined>;
  markersAfter: RowGroupMarker[];
}

/** The resolved options of each level, as the writers read them. */
export interface ResolvedRowGroupLevel {
  columnId: string;
  columnIndex: number;
  subtotals: boolean;
  collapsed: boolean;
  pageBreak: boolean;
  style?: { header?: CellStyle; subtotal?: CellStyle };
  label?: (context: any) => string;
  subtotalLabel?: string | ((context: any) => string);
}

export function resolveRowGroupLevels<T extends object>(params: {
  tableId: string;
  levels: readonly AnyRowGroupLevel[] | undefined;
  columns: ResolvedColumn<T>[];
  subRows?: SubRowGroups;
}): ResolvedRowGroupLevel[] | undefined {
  const levels = params.levels;
  if (!levels || levels.length === 0) return undefined;
  const outlineLevels = levels.length + (params.subRows ? 1 : 0);
  if (outlineLevels > EXCEL_MAX_OUTLINE_LEVELS) {
    throw new Error(
      `Table '${params.tableId}' groups its rows by ${levels.length} levels${params.subRows ? " and folds sub-rows under them" : ""}, which needs ${outlineLevels} outline levels. Excel allows ${EXCEL_MAX_OUTLINE_LEVELS}.`,
    );
  }
  return levels.map((level, index) => {
    const columnIndex = params.columns.findIndex((column) => column.id === level.column);
    const column = params.columns[columnIndex];
    if (!column) {
      throw new Error(
        `Table '${params.tableId}': groupBy[${index}] names column '${level.column}', which the table does not write. Columns: ${params.columns.map((candidate) => `'${candidate.id}'`).join(", ")}.`,
      );
    }
    if (column.formula) {
      throw new Error(
        `Table '${params.tableId}': groupBy[${index}] names column '${level.column}', a formula column. Its value is only known once Excel computes it; group by a column with an accessor.`,
      );
    }
    if (level.subtotalLabel !== undefined && level.subtotals !== true) {
      throw new Error(
        `Table '${params.tableId}': groupBy[${index}] ('${level.column}') sets subtotalLabel without subtotals: true, so it has no subtotal row to label.`,
      );
    }
    return {
      columnId: level.column,
      columnIndex,
      subtotals: level.subtotals === true,
      collapsed: level.collapsed === true,
      pageBreak: level.pageBreak === true,
      ...(level.style ? { style: level.style } : {}),
      ...(level.label ? { label: level.label } : {}),
      ...(level.subtotalLabel === undefined ? {} : { subtotalLabel: level.subtotalLabel }),
    };
  });
}

/** The value a record has in a grouped column, as written: accessor, default, transform, zone. */
export function resolveRowGroupKey<T extends object>(params: {
  tableId: string;
  column: ResolvedColumn<T>;
  row: T;
  rowIndex: number;
  ctx?: SchemaContext;
}): unknown {
  const { column, row } = params;
  const raw = column.accessor
    ? resolveAccessor(row, column.accessor as any, params.ctx)
    : undefined;
  const transformed = column.transform
    ? invokeRowTransform({
        ctx: params.ctx,
        row,
        rowIndex: params.rowIndex,
        transform: column.transform,
        value: raw,
      })
    : (raw ?? column.defaultValue ?? null);
  let value: unknown = transformed;
  if (Array.isArray(transformed)) {
    if (transformed.length > 1) {
      throw new Error(
        `Table '${params.tableId}': record ${params.rowIndex} has ${transformed.length} values in column '${column.id}', which groups the rows. A grouped column needs one value per record.`,
      );
    }
    value = transformed[0] ?? null;
  }
  if (typeof value === "bigint") value = Number(value);
  if (value instanceof Date && column.wallClock) {
    value = toWallClockValue(value as CellData, column.wallClock);
  }
  return value === undefined || value === "" ? null : value;
}

/** Keys group by value; dates by their time, and empty values together. */
class RowGroupIndex<TValue> {
  private readonly values = new Map<unknown, TValue>();
  private readonly dates = new Map<number, TValue>();

  get(key: unknown) {
    return key instanceof Date ? this.dates.get(key.getTime()) : this.values.get(key);
  }

  set(key: unknown, value: TValue) {
    if (key instanceof Date) this.dates.set(key.getTime(), value);
    else this.values.set(key, value);
  }

  delete(key: unknown) {
    if (key instanceof Date) this.dates.delete(key.getTime());
    else this.values.delete(key);
  }
}

export { RowGroupIndex };

/** Whether two keys belong to the same group. */
export function sameRowGroupKey(left: unknown, right: unknown) {
  if (left instanceof Date || right instanceof Date) {
    return left instanceof Date && right instanceof Date && left.getTime() === right.getTime();
  }
  return Object.is(left, right) || (left === 0 && right === 0);
}

function keyRank(key: unknown) {
  if (key === null) return 4;
  if (typeof key === "number" || key instanceof Date) return 0;
  if (typeof key === "string") return 1;
  if (typeof key === "boolean") return 2;
  return 3;
}

/** Ascending order: numbers and dates, then text (by code unit), then booleans; empty keys last. */
export function compareRowGroupKeys(left: unknown, right: unknown) {
  const rank = keyRank(left) - keyRank(right);
  if (rank !== 0) return rank;
  const a = left instanceof Date ? left.getTime() : left;
  const b = right instanceof Date ? right.getTime() : right;
  if (a === b || a === null) return 0;
  return (a as never) < (b as never) ? -1 : (a as never) > (b as never) ? 1 : 0;
}

/** Default label: the key as text, dates as `yyyy-mm-dd`, empty keys as `(blank)`. */
export function defaultRowGroupLabel(key: unknown) {
  if (key === null) return "(blank)";
  if (key instanceof Date) {
    const iso = key.toISOString();
    return iso.endsWith("T00:00:00.000Z") ? iso.slice(0, 10) : iso.slice(0, 19).replace("T", " ");
  }
  return String(key);
}

export function resolveRowGroupLabel(params: {
  tableId: string;
  level: ResolvedRowGroupLevel;
  levelIndex: number;
  key: unknown;
  count?: number;
  ctx?: SchemaContext;
}) {
  if (!params.level.label) return defaultRowGroupLabel(params.key);
  const label = params.level.label({
    key: params.key,
    ...(params.count === undefined ? {} : { count: params.count }),
    level: params.levelIndex,
    ctx: params.ctx,
  });
  if (typeof label !== "string") {
    throw new Error(
      `Table '${params.tableId}': the label of groupBy[${params.levelIndex}] ('${params.level.columnId}') returned ${label === null ? "null" : typeof label}; return text.`,
    );
  }
  return label;
}

/** Text of a group's subtotal label cells, or `undefined` when its level sets no `subtotalLabel`. */
export function resolveRowGroupSubtotalLabel(params: {
  tableId: string;
  level: ResolvedRowGroupLevel;
  levelIndex: number;
  key: unknown;
  count: number;
  ctx?: SchemaContext;
}) {
  const subtotalLabel = params.level.subtotalLabel;
  if (subtotalLabel === undefined || typeof subtotalLabel === "string") return subtotalLabel;
  const label = subtotalLabel({
    key: params.key,
    count: params.count,
    level: params.levelIndex,
    ctx: params.ctx,
  });
  if (typeof label !== "string") {
    throw new Error(
      `Table '${params.tableId}': the subtotalLabel of groupBy[${params.levelIndex}] ('${params.level.columnId}') returned ${label === null ? "null" : typeof label}; return text.`,
    );
  }
  return label;
}

interface GroupNode {
  key: unknown;
  indexes: number[];
  children?: GroupNode[];
}

/**
 * Orders the records group by group and lists the rows to insert around them. Groups keep the order
 * in which their key first appears unless the level sorts them; records keep their order inside a
 * group.
 */
export function planRowGroups<T extends object>(params: {
  tableId: string;
  levels: ResolvedRowGroupLevel[];
  sortBy: ReadonlyArray<AnyRowGroupLevel["sort"]>;
  columns: ResolvedColumn<T>[];
  rows: readonly T[];
  ctx?: SchemaContext;
  /** Summary rows of the schema each group repeats, by summary index. */
  subtotalIndexes: number[];
  subRows?: SubRowGroups;
  /** `s.cell()` reducers of one group. */
  summarize: (records: readonly T[]) => PlannedSummaryCell[];
}) {
  const { levels, rows } = params;
  const keys = levels.map((level) =>
    rows.map((row, rowIndex) =>
      resolveRowGroupKey({
        tableId: params.tableId,
        column: params.columns[level.columnIndex]!,
        row,
        rowIndex,
        ctx: params.ctx,
      }),
    ),
  );

  const build = (indexes: number[], levelIndex: number): GroupNode[] => {
    const index = new RowGroupIndex<GroupNode>();
    const nodes: GroupNode[] = [];
    for (const rowIndex of indexes) {
      const key = keys[levelIndex]![rowIndex];
      let node = index.get(key);
      if (!node) {
        node = { key, indexes: [] };
        index.set(key, node);
        nodes.push(node);
      }
      node.indexes.push(rowIndex);
    }
    const sort = params.sortBy[levelIndex];
    if (sort) {
      const compare =
        typeof sort === "function"
          ? sort
          : sort === "desc"
            ? (left: unknown, right: unknown) =>
                left === null || right === null
                  ? compareRowGroupKeys(left, right)
                  : compareRowGroupKeys(right, left)
            : compareRowGroupKeys;
      nodes.sort((left, right) => compare(left.key, right.key));
    }
    if (levelIndex + 1 < levels.length) {
      for (const node of nodes) node.children = build(node.indexes, levelIndex + 1);
    }
    return nodes;
  };

  const ordered: T[] = [];
  /** Input position of each ordered record, so errors can name the record as given. */
  const order: number[] = [];
  const markersBefore: Array<RowGroupMarker[] | undefined> = [];
  let pending: RowGroupMarker[] = [];
  const groups: PlannedRowGroup[] = [];
  const deeperSubtotals = levels.map((_, index) =>
    levels.slice(index + 1).some((level) => level.subtotals),
  );

  const emit = (nodes: GroupNode[], levelIndex: number) => {
    const level = levels[levelIndex]!;
    for (const node of nodes) {
      const group: PlannedRowGroup = {
        level: levelIndex,
        key: node.key,
        label: resolveRowGroupLabel({
          tableId: params.tableId,
          level,
          levelIndex,
          key: node.key,
          count: node.indexes.length,
          ctx: params.ctx,
        }),
        count: node.indexes.length,
        contentStart: -1,
        contentEnd: -1,
        holdsSubtotals: deeperSubtotals[levelIndex]!,
      };
      const subtotalLabel = level.subtotals
        ? resolveRowGroupSubtotalLabel({
            tableId: params.tableId,
            level,
            levelIndex,
            key: node.key,
            count: node.indexes.length,
            ctx: params.ctx,
          })
        : undefined;
      if (subtotalLabel !== undefined) group.subtotalLabel = subtotalLabel;
      groups.push(group);
      pending.push({ kind: "header", group });
      if (node.children) {
        emit(node.children, levelIndex + 1);
      } else {
        for (const rowIndex of node.indexes) {
          if (pending.length > 0) {
            markersBefore[ordered.length] = pending;
            pending = [];
          }
          ordered.push(rows[rowIndex]!);
          order.push(rowIndex);
        }
      }
      pending.push({ kind: "end", group });
      if (level.subtotals) {
        group.summaries = params.summarize(node.indexes.map((rowIndex) => rows[rowIndex]!));
        for (const summaryIndex of params.subtotalIndexes) {
          pending.push({ kind: "subtotal", group, summaryIndex });
        }
      }
    }
  };
  emit(build([...rows.keys()], 0), 0);

  const layout: RowGroupLayout = {
    levels: levels.length,
    collapsed: levels.map((level) => level.collapsed),
    ...(params.subRows ? { subRows: params.subRows } : {}),
    markersBefore,
    markersAfter: pending,
  };
  return { rows: ordered, order, layout, groups };
}

/** Rows a grouped table adds, as a count, for row limits. */
export function countRowGroupRows(layout: RowGroupLayout) {
  let count = 0;
  const visit = (markers: RowGroupMarker[] | undefined) => {
    for (const marker of markers ?? []) if (marker.kind !== "end") count += 1;
  };
  layout.markersBefore.forEach(visit);
  visit(layout.markersAfter);
  return count;
}

/** True when a level above `rowLevel` writes its groups folded, so the row starts hidden. */
function hiddenByGroups(collapsed: boolean[], rowLevel: number) {
  for (let index = 0; index < rowLevel && index < collapsed.length; index += 1) {
    if (collapsed[index]) return true;
  }
  return false;
}

/**
 * Outline of a group's label or subtotal row. The label row sits above its group's rows and holds
 * the outline button (`summaryBelow` is off), so it is the row marked collapsed.
 */
export function rowGroupRowOutline(
  collapsed: boolean[],
  row: PlannedGroupRow,
): WorksheetRowOutline | undefined {
  const level = row.group.level;
  const hidden = hiddenByGroups(collapsed, level);
  const folded = row.kind === "header" && collapsed[level] === true;
  if (level === 0 && !hidden && !folded) return undefined;
  return {
    level,
    ...(hidden ? { hidden: true } : {}),
    ...(folded ? { collapsed: true } : {}),
  };
}

/** Outline of one physical row of a record in a grouped table. */
export function rowGroupRecordOutline(
  layout: Pick<RowGroupLayout, "levels" | "collapsed" | "subRows">,
  subRowIndex: number,
  height: number,
): WorksheetRowOutline {
  const hidden = hiddenByGroups(layout.collapsed, layout.levels);
  const subRows = layout.subRows && height > 1 ? layout.subRows : undefined;
  if (subRows && subRowIndex > 0) {
    return {
      level: layout.levels + 1,
      ...(hidden || subRows.collapsed ? { hidden: true } : {}),
    };
  }
  return {
    level: layout.levels,
    ...(hidden ? { hidden: true } : {}),
    ...(subRows?.collapsed ? { collapsed: true } : {}),
  };
}

/** The deepest outline level a grouped table writes. */
export function rowGroupOutlineDepth(levels: number, subRows: boolean) {
  return levels + (subRows ? 1 : 0);
}

/**
 * Body rows (1-based, as conditional formats and validations number them) that hold records, as
 * ranges between label and subtotal rows.
 */
export function recordRowRanges(rows: ReadonlyArray<{ group?: unknown }>) {
  const ranges: Array<readonly [number, number]> = [];
  let start = -1;
  rows.forEach((row, index) => {
    if (row.group) {
      if (start >= 0) ranges.push([start + 1, index]);
      start = -1;
    } else if (start < 0) {
      start = index;
    }
  });
  if (start >= 0) ranges.push([start + 1, rows.length]);
  return ranges;
}

/** Summary rows of the schema that a group repeats: every one but rows made only of spacers. */
export function rowGroupSubtotalIndexes(
  summaries: ReadonlyArray<ReadonlyArray<{ spacer?: unknown }> | undefined>,
) {
  const kept = new Set<number>();
  for (const definitions of summaries) {
    definitions?.forEach((definition, index) => {
      if (!definition.spacer) kept.add(index);
    });
  }
  return [...kept].sort((left, right) => left - right);
}

/**
 * A subtotal row's `s.cell()` number sits inside the range of the outer `SUBTOTAL()` of its
 * column, which only skips other `SUBTOTAL()` cells: it would be counted twice.
 */
export function assertRowGroupReducersNotCounted(params: {
  tableId: string;
  groups: readonly PlannedRowGroup[];
  formulaColumns: ReadonlySet<string>;
}) {
  for (const group of params.groups) {
    for (const summary of group.summaries ?? []) {
      if (!params.formulaColumns.has(summary.columnId)) continue;
      const value = summary.value;
      if (typeof value === "number" || value instanceof Date) {
        throw new Error(
          `Table '${params.tableId}': column '${summary.columnId}' has a summary formula and a summary.cell() that returns a number. In a grouped table with subtotals, the number written on each group's subtotal row would be counted again by the column's SUBTOTAL(). Return text from the summary.cell(), or use summary.formula() for both.`,
        );
      }
    }
  }
}

/** Sheet rows of each record between two body rows, for row-aware summary formulas. */
export function recordRangesBetween(
  rows: ReadonlyArray<{
    group?: unknown;
    physicalRowIndex: number;
    logicalRowStartIndex: number;
    logicalRowHeight: number;
  }>,
  start: number,
  end: number,
  firstSheetRow: number,
) {
  const ranges: Array<{ startRow: number; endRow: number }> = [];
  for (let index = start; index <= end; index += 1) {
    const row = rows[index];
    if (!row || row.group || row.physicalRowIndex !== row.logicalRowStartIndex) continue;
    ranges.push({
      startRow: firstSheetRow + index,
      endRow: firstSheetRow + index + row.logicalRowHeight - 1,
    });
  }
  return ranges;
}

/**
 * Body rows a level with `pageBreak` starts pages at: each group's label row, unless it follows
 * another label row (the first group under its parent) or opens the table.
 */
export function rowGroupPageBreaks(
  rows: ReadonlyArray<{ group?: PlannedGroupRow }>,
  levels: ReadonlyArray<{ pageBreak: boolean }>,
  firstSheetRow: number,
) {
  if (!levels.some((level) => level.pageBreak)) return [];
  const breaks: number[] = [];
  rows.forEach((row, index) => {
    if (row.group?.kind !== "header" || !levels[row.group.group.level]?.pageBreak) return;
    if (index === 0 || rows[index - 1]!.group?.kind === "header") return;
    breaks.push(firstSheetRow + index);
  });
  return breaks;
}
