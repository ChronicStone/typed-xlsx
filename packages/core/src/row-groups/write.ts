import { serializeCell } from "../ooxml/cells";
import type { SharedStringsCollector } from "../ooxml/shared-strings";
import type { StylesCollector } from "../styles/collector";
import {
  summaryPaddingValue,
  withTableCellPadding,
  withTableDefaultRowGroupHeaderStyle,
  withTableDefaultRowGroupSubtotalStyle,
} from "../styles/defaults";
import type { SummaryDefinition, SummaryResolvedValue } from "../summary/runtime";
import type { FormulaRangeStats } from "../formula/evaluate";
import type { CellData } from "../cell-data";
import type { FormulaTableResolver } from "../workbook/internal/cross-table";
import type { TextOverflowPolicy } from "../workbook/internal/limits";
import type { PlannedSummaryCell, TableStyleDefaults } from "../workbook/types";
import type { WorksheetConditionalFormattingBlock } from "../styles/conditional-runtime";
import { lazySummaryRow, resolveSummaryValue } from "../workbook/internal/summaries";
import type { PlannedRowGroup, ResolvedRowGroupLevel } from "./plan";
import { isLabelSummary } from "../summary/builder";

/** A grouped table's columns, as its label and subtotal rows read them. */
export interface RowGroupColumn {
  id: string;
  hidden?: boolean;
  summary?: ReadonlyArray<SummaryDefinition<any, any>>;
}

/** The label goes in the first column a reader sees, so a hidden first column does not hide it. */
export function rowGroupLabelColumn(columns: ReadonlyArray<{ hidden?: boolean }>) {
  const index = columns.findIndex((column) => !column.hidden);
  return index < 0 ? 0 : index;
}

/** Style indexes of a table's label and subtotal rows, registered once per level. */
export class RowGroupStyles {
  private readonly cache = new Map<string, number>();

  /**
   * Forgets the style ids from `xfCount` on, after a rejected stream batch dropped the styles it
   * added: a later style may take the same id.
   */
  forgetStylesFrom(xfCount: number) {
    for (const [key, index] of this.cache) if (index >= xfCount) this.cache.delete(key);
  }

  constructor(
    private readonly styles: StylesCollector,
    private readonly defaults: TableStyleDefaults | undefined,
    private readonly levels: ResolvedRowGroupLevel[],
  ) {}

  header(level: number, label: boolean) {
    const key = `h${level}:${label}`;
    let index = this.cache.get(key);
    if (index === undefined) {
      index = this.styles.addStyle(
        withTableCellPadding(
          this.defaults,
          withTableDefaultRowGroupHeaderStyle(this.defaults, this.levels[level]?.style?.header),
          label ? "" : null,
        ),
      );
      this.cache.set(key, index);
    }
    return index;
  }

  blankSubtotal(level: number) {
    const key = `s${level}`;
    let index = this.cache.get(key);
    if (index === undefined) {
      index = this.styles.addStyle(
        withTableCellPadding(
          this.defaults,
          withTableDefaultRowGroupSubtotalStyle(
            this.defaults,
            undefined,
            this.levels[level]?.style?.subtotal,
          ),
          null,
        ),
      );
      this.cache.set(key, index);
    }
    return index;
  }

  subtotal(level: number, summary: PlannedSummaryCell) {
    if (summary.unstyled) return this.blankSubtotal(level);
    return this.styles.addStyle(
      withTableCellPadding(
        this.defaults,
        withTableDefaultRowGroupSubtotalStyle(
          this.defaults,
          summary.style,
          this.levels[level]?.style?.subtotal,
        ),
        summaryPaddingValue(summary.value),
      ),
    );
  }
}

/** Cells of a group's label row: the label in the first visible column, the band across. */
export function writeRowGroupHeaderCells(params: {
  group: PlannedRowGroup;
  columns: readonly RowGroupColumn[];
  /** Sheet row, 0-based. */
  row: number;
  columnOffset: number;
  styles: RowGroupStyles;
  sharedStrings: SharedStringsCollector;
  textOverflow?: TextOverflowPolicy;
}) {
  const labelColumn = rowGroupLabelColumn(params.columns);
  return params.columns.map((_, columnIndex) =>
    serializeCell(
      params.row,
      params.columnOffset + columnIndex,
      columnIndex === labelColumn ? params.group.label : null,
      params.sharedStrings,
      params.styles.header(params.group.level, columnIndex === labelColumn),
      undefined,
      params.textOverflow,
    ),
  );
}

/**
 * Cells of one subtotal row of a group: the schema's summary row `summaryIndex`, over the group's
 * rows. Summary formulas become `SUBTOTAL()`, which skips the subtotal rows inside the group.
 */
export function writeRowGroupSubtotalCells(params: {
  group: PlannedRowGroup;
  summaryIndex: number;
  columns: readonly RowGroupColumn[];
  /** Sheet row, 0-based. */
  row: number;
  /** Sheet rows (0-based) of the group's rows, between its label and its first subtotal row. */
  startRow: number;
  endRow: number;
  columnOffset: number;
  styles: RowGroupStyles;
  sharedStrings: SharedStringsCollector;
  textOverflow?: TextOverflowPolicy;
  /** Folded detail values of a column, when formula values are stored. */
  rangeStats?: (columnIndex: number) => FormulaRangeStats;
  /** Sheet rows of each of the group's records, for row-aware summary formulas. */
  records: () => Array<{ startRow: number; endRow: number }>;
  /** Receives a summary's conditional formats and the cell (0-based) they go on. */
  conditionalFormatting?: (
    blocks: WorksheetConditionalFormattingBlock[],
    row: number,
    column: number,
  ) => void;
  /** The tables the schema reads (`.uses()`), for summary formulas that read them. */
  tables?: FormulaTableResolver;
}) {
  const summaries = new Map(
    (params.group.summaries ?? [])
      .filter((summary) => summary.summaryIndex === params.summaryIndex)
      .map((summary) => [summary.columnId, summary]),
  );
  let records: Array<{ startRow: number; endRow: number }> | undefined;
  // `refs.summary(id)` reads the same summary row of this group: its subtotal of `id`.
  const summaryRow = {
    row: params.row,
    column: (columnId: string) => {
      const index = params.columns.findIndex((candidate) => candidate.id === columnId);
      return index >= 0 &&
        summaries.has(columnId) &&
        params.columns[index]!.summary?.[params.summaryIndex]
        ? params.columnOffset + index
        : undefined;
    },
    value: (columnId: string): CellData | undefined => valueOf(columnId) as CellData | undefined,
  };
  // The level's subtotalLabel replaces the label cells, or fills the first visible cell when the
  // summary row has none and that cell is empty.
  const subtotalLabel = params.group.subtotalLabel;
  const labelCells =
    subtotalLabel === undefined
      ? undefined
      : params.columns.flatMap((column, index) => {
          const definition = summaries.has(column.id) && column.summary?.[params.summaryIndex];
          return definition && isLabelSummary(definition) ? [index] : [];
        });
  const fallbackLabelColumn =
    labelCells?.length === 0 ? rowGroupLabelColumn(params.columns) : undefined;
  // What each cell shows, label included, so `refs.summary(id)` reads the same text.
  const valueOf = lazySummaryRow((columnId): SummaryResolvedValue | undefined => {
    const columnIndex = params.columns.findIndex((candidate) => candidate.id === columnId);
    const value = computedValueOf(columnId);
    if (
      labelCells?.includes(columnIndex) ||
      (columnIndex === fallbackLabelColumn && (value === null || value === ""))
    ) {
      return subtotalLabel!;
    }
    return value;
  });
  const computedValueOf = (columnId: string): SummaryResolvedValue | undefined => {
    const columnIndex = params.columns.findIndex((candidate) => candidate.id === columnId);
    const column = params.columns[columnIndex];
    const summary = summaries.get(columnId);
    const definition = summary && column?.summary?.[params.summaryIndex];
    if (!column || !summary || !definition) return undefined;
    const sheetColumn = params.columnOffset + columnIndex;
    const rangeStats = params.rangeStats;
    return resolveSummaryValue({
      definition,
      value: summary.value,
      owner: { columnId: column.id, summaryIndex: params.summaryIndex },
      rangeStats: rangeStats ? () => rangeStats(columnIndex) : undefined,
      formulaContext: {
        startRow: params.startRow,
        endRow: params.endRow,
        column: sheetColumn,
        get logicalRows() {
          return (records ??= params.records());
        },
        subtotal: { rangeHasSubtotals: params.group.holdsSubtotals },
        summaryRow,
        ...(params.tables ? { tables: params.tables } : {}),
      },
    });
  };
  return params.columns.map((column, columnIndex) => {
    const sheetColumn = params.columnOffset + columnIndex;
    const summary = summaries.get(column.id);
    const definition = summary && column.summary?.[params.summaryIndex];
    if (!summary || !definition) {
      return serializeCell(
        params.row,
        sheetColumn,
        columnIndex === fallbackLabelColumn ? subtotalLabel! : null,
        params.sharedStrings,
        params.styles.blankSubtotal(params.group.level),
        undefined,
        params.textOverflow,
      );
    }
    const value = valueOf(column.id)!;
    if (summary.conditionalFormatting) {
      params.conditionalFormatting?.(summary.conditionalFormatting, params.row, sheetColumn);
    }
    return serializeCell(
      params.row,
      sheetColumn,
      value,
      params.sharedStrings,
      params.styles.subtotal(params.group.level, summary),
      undefined,
      params.textOverflow,
    );
  });
}
