import type { CellData } from "../cell-data";
import { createFormulaRangeStats, stepFormulaRangeStats } from "../formula/evaluate";
import type { FormulaRangeStats } from "../formula/evaluate";
import type { SharedStringsCollector } from "../ooxml/shared-strings";
import { writeWorksheetRow } from "../ooxml/worksheet-parts";
import { createSummaryBindings, type ResolvedColumn, type SummaryBinding } from "../planner/rows";
import { clampRowHeight, getDefaultRowHeight } from "../planner/metrics";
import type { SchemaContext } from "../schema/builder";
import type { TextOverflowPolicy } from "../workbook/internal/limits";
import { buildPlannedSummaries } from "../workbook/internal/summaries";
import type { WorksheetConditionalFormattingBlock } from "../styles/conditional-runtime";
import {
  assertRowGroupReducersNotCounted,
  defaultRowGroupLabel,
  resolveRowGroupKey,
  resolveRowGroupLabel,
  resolveRowGroupSubtotalLabel,
  rowGroupRowOutline,
  RowGroupIndex,
  sameRowGroupKey,
  type PlannedGroupRow,
  type PlannedRowGroup,
  type ResolvedRowGroupLevel,
} from "./plan";
import {
  writeRowGroupHeaderCells,
  writeRowGroupSubtotalCells,
  type RowGroupColumn,
  type RowGroupStyles,
} from "./write";

interface OpenGroup {
  group: PlannedRowGroup;
  /** Label row, 0-based within the body. */
  headerRow: number;
  firstRecord: number;
  lastRecord: number;
  bindings?: SummaryBinding<any>[];
  /** Detail values of each summarized column, when formula values are stored. */
  stats?: Map<number, FormulaRangeStats>;
}

type UndoEntry =
  | { kind: "add"; level: number; key: unknown }
  | { kind: "replace"; level: number; previous: RowGroupIndex<true> };

/**
 * Groups streamed records, which must arrive sorted by every level. Writes each group's label row
 * when its first record arrives and its subtotal rows when the next group starts (or the table
 * ends). Keeps the open groups, and the keys of the groups closed under each open parent, to reject
 * a key that comes back.
 */
export class StreamRowGrouper<T extends object> {
  private stack: OpenGroup[] = [];
  /** Keys of groups already closed, per level, under the currently open parent. */
  private closed: RowGroupIndex<true>[];
  private undo: UndoEntry[] = [];
  /** Body rows each record range starts and ends at (1-based), between label and subtotal rows. */
  readonly recordRanges: Array<[number, number]> = [];
  /** Body rows (0-based) a level with `pageBreak` starts a page at. */
  readonly pageBreaks: number[] = [];
  /** Conditional formats of subtotal cells, at their row (from the table's top) and column. */
  readonly conditionalFormatting: Array<{
    blocks: WorksheetConditionalFormattingBlock[];
    row: number;
    column: number;
  }> = [];
  private lastRowKind: "header" | "subtotal" | "record" | undefined;
  private readonly formulaColumns: Set<string>;
  private readonly columnsForWrite: RowGroupColumn[];

  /** See {@link RowGroupStyles.forgetStylesFrom}. */
  forgetStylesFrom(xfCount: number) {
    this.params.styles.forgetStylesFrom(xfCount);
  }

  constructor(
    private readonly params: {
      tableId: string;
      levels: ResolvedRowGroupLevel[];
      columns: ResolvedColumn<T>[];
      summaries: Array<ReadonlyArray<{ formula?: unknown }> | undefined>;
      subtotalIndexes: number[];
      ctx?: SchemaContext;
      storeFormulaValues: boolean;
      /** Rows above the body: the spool numbers rows from the table's top. */
      headerRows: number;
      rowHeight?: number;
      styles: RowGroupStyles;
      sharedStrings: SharedStringsCollector;
      textOverflow?: TextOverflowPolicy;
      /** Body rows (0-based) of records `first` to `last`, for row-aware summary formulas. */
      records: (first: number, last: number) => Array<{ startRow: number; endRow: number }>;
      /** The tables the schema reads, once bound, for summary formulas that read them. */
      tables?: () => import("../workbook/internal/cross-table").FormulaTableResolver | undefined;
    },
  ) {
    this.closed = params.levels.map(() => new RowGroupIndex<true>());
    this.formulaColumns = new Set(
      params.columns
        .filter((_, index) => params.summaries[index]?.some((summary) => summary.formula))
        .map((column) => column.id),
    );
    this.columnsForWrite = params.columns.map((column, index) => ({
      id: column.id,
      hidden: column.hidden,
      summary: params.summaries[index] as RowGroupColumn["summary"],
    }));
  }

  get openLevels() {
    return this.stack.length;
  }

  /** What a batch changes, so a batch that throws leaves the groups as they were. */
  /** Set when a group's `s.cell()` reducer threw during the current batch. */
  reducerFailed = false;

  checkpoint() {
    this.undo = [];
    this.reducerFailed = false;
    return {
      stack: this.stack.map((open) => ({
        open,
        group: { ...open.group },
        lastRecord: open.lastRecord,
        accumulators: open.bindings?.map((binding) => binding.runtime.accumulator),
        stats: open.stats
          ? [...open.stats].map(([column, stats]) => [column, { ...stats }] as const)
          : undefined,
      })),
      recordRanges: this.recordRanges.length,
      lastRange: this.recordRanges.at(-1)?.[1],
      pageBreaks: this.pageBreaks.length,
      conditionalFormatting: this.conditionalFormatting.length,
      lastRowKind: this.lastRowKind,
    };
  }

  /** True when an open group's reducer keeps an object, which a failed batch may have changed. */
  holdsObjectAccumulators() {
    return this.stack.some((open) =>
      open.bindings?.some(
        (binding) => typeof binding.runtime.accumulator === "object" && binding.runtime.accumulator,
      ),
    );
  }

  restore(checkpoint: ReturnType<StreamRowGrouper<T>["checkpoint"]>) {
    for (let index = this.undo.length - 1; index >= 0; index -= 1) {
      const entry = this.undo[index]!;
      if (entry.kind === "add") this.closed[entry.level]!.delete(entry.key);
      else this.closed[entry.level] = entry.previous;
    }
    this.undo = [];
    this.stack = checkpoint.stack.map((saved) => {
      delete saved.open.group.summaries;
      Object.assign(saved.open.group, saved.group);
      saved.open.lastRecord = saved.lastRecord;
      saved.open.bindings?.forEach((binding, index) => {
        binding.runtime.accumulator = saved.accumulators![index];
      });
      if (saved.stats) {
        for (const [column, stats] of saved.stats)
          Object.assign(saved.open.stats!.get(column)!, stats);
      }
      return saved.open;
    });
    this.recordRanges.length = checkpoint.recordRanges;
    if (checkpoint.lastRange !== undefined) this.recordRanges.at(-1)![1] = checkpoint.lastRange;
    this.pageBreaks.length = checkpoint.pageBreaks;
    this.conditionalFormatting.length = checkpoint.conditionalFormatting;
    this.lastRowKind = checkpoint.lastRowKind;
  }

  /**
   * Closes the groups a record leaves and opens the ones it starts. Returns the rows written
   * before it: subtotal rows of closed groups, then label rows of new ones.
   */
  beforeRecord(row: T, logicalRowIndex: number, nextBodyRow: number) {
    const keys = this.params.levels.map((level) =>
      resolveRowGroupKey({
        tableId: this.params.tableId,
        column: this.params.columns[level.columnIndex]!,
        row,
        rowIndex: logicalRowIndex,
        ctx: this.params.ctx,
      }),
    );
    let level = 0;
    while (
      level < this.stack.length &&
      sameRowGroupKey(this.stack[level]!.group.key, keys[level])
    ) {
      level += 1;
    }
    let xml = "";
    let rows = 0;
    if (level < this.stack.length) {
      const closed = this.closeFrom(level, nextBodyRow);
      xml += closed.xml;
      rows += closed.rows;
    }
    for (let open = level; open < this.params.levels.length; open += 1) {
      const key = keys[open];
      if (this.closed[open]!.get(key)) {
        const levelOptions = this.params.levels[open]!;
        const path = keys
          .slice(0, open)
          .map((parent) => JSON.stringify(defaultRowGroupLabel(parent)))
          .join(" > ");
        throw new Error(
          `Table '${this.params.tableId}': groupBy '${levelOptions.columnId}' key ${JSON.stringify(defaultRowGroupLabel(key))}${path ? ` (under ${path})` : ""} came back at record ${logicalRowIndex} after its group closed. A streamed table writes each group as its rows arrive, so rows must be sorted by ${this.params.levels.map((entry) => entry.columnId).join(", then ")} before they are committed.`,
        );
      }
      const opened = this.openGroup(open, key, logicalRowIndex, nextBodyRow + rows);
      xml += opened;
      rows += 1;
    }
    return { xml, rows };
  }

  /** Counts a record into its open groups once it is planned. */
  afterRecord(
    row: T,
    logicalRowIndex: number,
    startRow: number,
    height: number,
    valuesByColumn: ReadonlyArray<ReadonlyArray<CellData> | undefined>,
  ) {
    const last = this.recordRanges.at(-1);
    if (last && this.lastRowKind === "record" && last[1] === startRow) last[1] = startRow + height;
    else this.recordRanges.push([startRow + 1, startRow + height]);
    this.lastRowKind = "record";
    for (const open of this.stack) {
      open.group.count += 1;
      open.lastRecord = logicalRowIndex;
      if (open.bindings) {
        try {
          for (const binding of open.bindings) {
            binding.runtime.accumulator = binding.definition.step(
              binding.runtime.accumulator,
              row,
              logicalRowIndex,
              { ctx: this.params.ctx },
            );
          }
        } catch (error) {
          this.reducerFailed = true;
          throw error;
        }
      }
      if (open.stats) {
        for (const [column, stats] of open.stats) {
          for (const value of valuesByColumn[column] ?? []) stepFormulaRangeStats(stats, value);
        }
      }
    }
  }

  /** Closes every open group at the end of the table. */
  finish(nextBodyRow: number) {
    return this.stack.length > 0 ? this.closeFrom(0, nextBodyRow) : { xml: "", rows: 0 };
  }

  private openGroup(level: number, key: unknown, logicalRowIndex: number, bodyRow: number) {
    const options = this.params.levels[level]!;
    const group: PlannedRowGroup = {
      level,
      key,
      label: resolveRowGroupLabel({
        tableId: this.params.tableId,
        level: options,
        levelIndex: level,
        key,
        ctx: this.params.ctx,
      }),
      count: 0,
      contentStart: bodyRow + 1,
      contentEnd: -1,
      holdsSubtotals: this.params.levels.slice(level + 1).some((entry) => entry.subtotals),
    };
    if (options.pageBreak && bodyRow > 0 && this.lastRowKind !== "header") {
      this.pageBreaks.push(bodyRow);
    }
    const open: OpenGroup = {
      group,
      headerRow: bodyRow,
      firstRecord: logicalRowIndex,
      lastRecord: logicalRowIndex,
      ...(options.subtotals
        ? {
            bindings: createSummaryBindings(this.params.columns),
            ...(this.params.storeFormulaValues
              ? {
                  stats: new Map(
                    this.params.columns.flatMap((column, index) =>
                      this.formulaColumns.has(column.id)
                        ? [[index, createFormulaRangeStats()] as const]
                        : [],
                    ),
                  ),
                }
              : {}),
          }
        : {}),
    };
    this.stack.push(open);
    this.lastRowKind = "header";
    return this.writeRow({ kind: "header", group }, bodyRow, () =>
      writeRowGroupHeaderCells({
        group,
        columns: this.columnsForWrite,
        row: this.params.headerRows + bodyRow,
        columnOffset: 0,
        styles: this.params.styles,
        sharedStrings: this.params.sharedStrings,
        textOverflow: this.params.textOverflow,
      }),
    );
  }

  private closeFrom(level: number, bodyRow: number) {
    let xml = "";
    let rows = 0;
    while (this.stack.length > level) {
      const open = this.stack.pop()!;
      const group = open.group;
      const closedLevel = this.stack.length;
      group.contentEnd = bodyRow + rows - 1;
      // The closed group's children are done with: a later parent starts their keys afresh.
      if (closedLevel + 1 < this.closed.length) {
        this.undo.push({
          kind: "replace",
          level: closedLevel + 1,
          previous: this.closed[closedLevel + 1]!,
        });
        this.closed[closedLevel + 1] = new RowGroupIndex<true>();
      }
      this.closed[closedLevel]!.set(group.key, true);
      this.undo.push({ kind: "add", level: closedLevel, key: group.key });
      if (!open.bindings) continue;
      group.summaries = buildPlannedSummaries(open.bindings, this.params.columns, this.params.ctx);
      const subtotalLabel = resolveRowGroupSubtotalLabel({
        tableId: this.params.tableId,
        level: this.params.levels[closedLevel]!,
        levelIndex: closedLevel,
        key: group.key,
        count: group.count,
        ctx: this.params.ctx,
      });
      if (subtotalLabel !== undefined) group.subtotalLabel = subtotalLabel;
      assertRowGroupReducersNotCounted({
        tableId: this.params.tableId,
        groups: [group],
        formulaColumns: this.formulaColumns,
      });
      for (const summaryIndex of this.params.subtotalIndexes) {
        const row = bodyRow + rows;
        xml += this.writeRow({ kind: "subtotal", group, summaryIndex }, row, () =>
          writeRowGroupSubtotalCells({
            group,
            summaryIndex,
            columns: this.columnsForWrite,
            row: this.params.headerRows + row,
            startRow: this.params.headerRows + group.contentStart,
            endRow: this.params.headerRows + group.contentEnd,
            columnOffset: 0,
            styles: this.params.styles,
            sharedStrings: this.params.sharedStrings,
            textOverflow: this.params.textOverflow,
            rangeStats: open.stats ? (column) => open.stats!.get(column)! : undefined,
            records: () =>
              this.params.records(open.firstRecord, open.lastRecord).map((range) => ({
                startRow: this.params.headerRows + range.startRow,
                endRow: this.params.headerRows + range.endRow,
              })),
            conditionalFormatting: (blocks, cellRow, column) =>
              this.conditionalFormatting.push({ blocks, row: cellRow, column }),
            tables: this.params.tables?.(),
          }),
        );
        rows += 1;
        this.lastRowKind = "subtotal";
      }
    }
    return { xml, rows };
  }

  private writeRow(row: PlannedGroupRow, bodyRow: number, cells: () => string[]) {
    return writeWorksheetRow(
      this.params.headerRows + bodyRow + 1,
      clampRowHeight(Math.max(getDefaultRowHeight(), this.params.rowHeight ?? 0)),
      cells().join(""),
      rowGroupRowOutline(
        this.params.levels.map((level) => level.collapsed),
        row,
      ),
    );
  }
}
