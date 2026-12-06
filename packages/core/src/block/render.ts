import { formulaCell, FormulaError, type CellData } from "../cell-data";
import { aggregateFormulaRange, type FormulaRangeStats } from "../formula/evaluate";
import type { FormulaScopeAggregateName } from "../formula/expr";
import { absoluteCellRef, qualifySheetRange } from "../formula/sheet-ranges";
import { escapeStructuredReferenceHeader } from "../formula/structured-reference";
import { serializeCell } from "../ooxml/cells";
import { COLUMN_WIDTH_PADDING } from "../ooxml/worksheet-parts";
import type { SharedStringsCollector } from "../ooxml/shared-strings";
import type { PrimitiveCellValue } from "../schema/builder";
import type { StylesCollector } from "../styles/collector";
import { deepMerge } from "../styles/merge";
import type { SpreadsheetTheme } from "../styles/theme";
import type { CellStyle } from "../styles/types";
import {
  storesFormulaValues,
  type WorkbookFormulaValues,
} from "../workbook/internal/formula-values";
import type { PositionedBlock, PositionedMergeRange } from "../workbook/internal/layout";
import type { TextOverflowPolicy } from "../workbook/internal/limits";
import type { WorksheetImage } from "../workbook/types";
import type { BlockAggregateValue, BlockPlan } from "./plan";
import { isBlockAggregate } from "./refs";
import { resolveBlockPartStyles } from "./styles";
import type { BlockAggregate, BlockAggregateName } from "./types";

const AGGREGATE_FUNCTIONS: Record<BlockAggregateName, FormulaScopeAggregateName> = {
  sum: "SUM",
  average: "AVERAGE",
  count: "COUNTA",
  min: "MIN",
  max: "MAX",
};

/** A table a KPI can read: where it is and, when they are known, its values. */
export interface BlockSourceTable {
  sheet: string;
  table: string;
  kind: "report" | "excel-table";
  columns: ReadonlyArray<{ id: string; headerLabel: string }>;
  /** Rows of data. An Excel table without any still keeps one blank body row on the sheet. */
  rowCount: number;
  excelTableName?: string;
  /**
   * Body rows (1-based) holding records, for a table that groups its rows (`groupBy`). Its label
   * and subtotal rows sit between them, so a KPI reads these ranges, not the whole body.
   */
  recordRanges?: ReadonlyArray<readonly [number, number]>;
  /** Record cells of a column, folded; `undefined` when the values are gone. */
  stats(columnIndex: number): FormulaRangeStats | undefined;
  /** Where its body starts, once the sheet is laid out. Rows and columns are 0-based. */
  location?: { worksheetName: string; bodyRow: number; columnOffset: number };
}

/** The tables of a workbook, by sheet name and table id, for KPIs. */
export class BlockSources {
  private readonly tables = new Map<string, BlockSourceTable[]>();
  private readonly sheetCounts = new Map<string, number>();

  addSheet(name: string) {
    this.sheetCounts.set(name, (this.sheetCounts.get(name) ?? 0) + 1);
  }

  add(source: BlockSourceTable) {
    const key = `${source.sheet}\u0000${source.table}`;
    this.tables.set(key, [...(this.tables.get(key) ?? []), source]);
  }

  get(sheet: string, table: string) {
    return this.tables.get(`${sheet}\u0000${table}`)?.[0];
  }

  /** The table and column an aggregate reads, with an error naming the block when it is missing. */
  locate(blockId: string, aggregate: BlockAggregate) {
    const { sheet, table } = aggregate.source;
    const label = `"${sheet}/${table}"`;
    if ((this.sheetCounts.get(sheet) ?? 0) > 1) {
      throw new Error(
        `Block "${blockId}": sheet "${sheet}" is declared more than once, so ${label} is ambiguous.`,
      );
    }
    const entries = this.tables.get(`${sheet}\u0000${table}`) ?? [];
    if (entries.length !== 1) {
      throw new Error(
        entries.length === 0
          ? `Block "${blockId}": no table "${table}" on sheet "${sheet}".`
          : `Block "${blockId}": sheet "${sheet}" has several tables with id "${table}".`,
      );
    }
    const source = entries[0]!;
    const columnIndex = source.columns.findIndex((column) => column.id === aggregate.column);
    if (columnIndex < 0) {
      throw new Error(
        `Block "${blockId}": column "${aggregate.column}" is not rendered in table ${label}. Rendered columns: ${source.columns.map((column) => column.id).join(", ")}.`,
      );
    }
    return { source, columnIndex };
  }
}

/** What an aggregate gives over a report table without rows, which has no body range to read. */
function emptyReportValue(aggregate: BlockAggregateName): PrimitiveCellValue {
  return aggregate === "sum" || aggregate === "count" ? 0 : null;
}

/** The value Excel computes for an aggregate, when the source's values are known. */
function aggregateValue(
  aggregate: BlockAggregate,
  source: BlockSourceTable,
  columnIndex: number,
): PrimitiveCellValue | FormulaError | undefined {
  if (source.rowCount === 0) {
    if (source.kind === "report") return emptyReportValue(aggregate.aggregate);
    // An Excel table without rows keeps one blank row: AVERAGE is wrapped to stay blank.
    return aggregate.aggregate === "average" ? "" : 0;
  }
  const stats = source.stats(columnIndex);
  return stats ? aggregateFormulaRange(AGGREGATE_FUNCTIONS[aggregate.aggregate], stats) : undefined;
}

/**
 * Prepares a sheet's blocks for layout: each KPI over a table gets the value it shows, and each
 * block the styles of its theme. The theme is the block's own, else the theme of the table it is
 * placed against (through other blocks), else the sheet's first table's.
 */
export function prepareSheetBlocks(params: {
  blocks: readonly BlockPlan[];
  tableThemes: ReadonlyMap<string, SpreadsheetTheme | undefined>;
  firstTableTheme?: SpreadsheetTheme;
  rightToLeft?: boolean;
  sources: BlockSources;
  formulaValues?: WorkbookFormulaValues;
}) {
  const byId = new Map(params.blocks.map((block) => [block.id, block]));
  const themeOf = (block: BlockPlan, depth = 0): SpreadsheetTheme | undefined => {
    if (block.theme) return block.theme;
    const target = block.place?.target;
    if (target !== undefined && depth < params.blocks.length) {
      if (params.tableThemes.has(target)) return params.tableThemes.get(target);
      const targetBlock = byId.get(target);
      if (targetBlock) return themeOf(targetBlock, depth + 1);
    }
    return params.firstTableTheme;
  };

  for (const block of params.blocks) {
    block.partStyles = resolveBlockPartStyles(block, themeOf(block), params.rightToLeft);
    const aggregates = new Map<number, BlockAggregateValue>();
    block.kpis.forEach((kpi, index) => {
      if (!isBlockAggregate(kpi.value)) return;
      const { source, columnIndex } = params.sources.locate(block.id, kpi.value);
      const value = aggregateValue(kpi.value, source, columnIndex);
      aggregates.set(index, {
        value: value instanceof FormulaError ? undefined : value,
        ...(value instanceof FormulaError ? { error: value } : {}),
        store: storesFormulaValues(params.formulaValues, source.kind),
      });
    });
    block.aggregates = aggregates;
  }
}

/** The cell a KPI over a table writes: a formula, or a value when the table has no body range. */
function aggregateCell(
  blockId: string,
  aggregate: BlockAggregate,
  computed: BlockAggregateValue | undefined,
  sources: BlockSources,
): CellData {
  const { source, columnIndex } = sources.locate(blockId, aggregate);
  const fn = AGGREGATE_FUNCTIONS[aggregate.aggregate];
  const stored = computed?.store ? (computed.error ?? computed.value) : undefined;
  if (source.excelTableName) {
    const ref = `${source.excelTableName}[${escapeStructuredReferenceHeader(source.columns[columnIndex]!.headerLabel)}]`;
    const formula =
      aggregate.aggregate === "average" && source.rowCount === 0
        ? `IFERROR(AVERAGE(${ref}),"")`
        : `${fn}(${ref})`;
    return formulaCell(formula, stored);
  }
  if (source.rowCount === 0) return emptyReportValue(aggregate.aggregate);
  const location = source.location;
  if (!location) {
    throw new Error(
      `Block "${blockId}": table "${source.sheet}/${source.table}" was not laid out.`,
    );
  }
  const column = location.columnOffset + columnIndex;
  const range = (first: number, last: number) =>
    qualifySheetRange(
      location.worksheetName,
      absoluteCellRef(location.bodyRow + first, column),
      absoluteCellRef(location.bodyRow + last, column),
    );
  if (source.recordRanges) {
    return formulaCell(
      groupedAggregateFormula(
        blockId,
        aggregate,
        source.recordRanges.map(([start, end]) => range(start - 1, end - 1)),
        range(0, source.rowCount - 1),
      ),
      stored,
    );
  }
  return formulaCell(`${fn}(${range(0, source.rowCount - 1)})`, stored);
}

/** Excel rejects a function call with more arguments than this. */
const EXCEL_MAX_FUNCTION_ARGUMENTS = 255;
/** Excel rejects formula text longer than this. */
const EXCEL_MAX_FORMULA_CHARACTERS = 8_192;
/** `SUBTOTAL()` codes that skip the subtotal rows' own `SUBTOTAL()` cells. */
const SUBTOTAL_CODES: Partial<Record<BlockAggregateName, number>> = {
  sum: 9,
  average: 1,
  min: 5,
  max: 4,
};

/**
 * A KPI over a table that groups its rows reads its record ranges only, so the label and subtotal
 * rows are not counted: `SUM('S'!$E$8:$E$9,'S'!$E$12:$E$13)`. Past 255 ranges the calls nest. When
 * that is longer than Excel's 8,192 characters, sums, averages, minimums and maximums fall back to
 * `SUBTOTAL()` over the body, which skips the subtotal cells; a count has no such fallback.
 */
function groupedAggregateFormula(
  blockId: string,
  aggregate: BlockAggregate,
  areas: string[],
  body: string,
) {
  const nest = (outer: string, inner: string, parts: string[]): string => {
    if (parts.length <= EXCEL_MAX_FUNCTION_ARGUMENTS) return `${inner}(${parts.join(",")})`;
    const groups: string[] = [];
    for (let start = 0; start < parts.length; start += EXCEL_MAX_FUNCTION_ARGUMENTS) {
      groups.push(
        `${inner}(${parts.slice(start, start + EXCEL_MAX_FUNCTION_ARGUMENTS).join(",")})`,
      );
    }
    return nest(outer, outer, groups);
  };
  const formula = (() => {
    switch (aggregate.aggregate) {
      case "sum":
        return nest("SUM", "SUM", areas);
      case "min":
        return nest("MIN", "MIN", areas);
      case "max":
        return nest("MAX", "MAX", areas);
      case "count":
        return nest("SUM", "COUNTA", areas);
      case "average":
        return areas.length <= EXCEL_MAX_FUNCTION_ARGUMENTS
          ? `AVERAGE(${areas.join(",")})`
          : `${nest("SUM", "SUM", areas)}/${nest("SUM", "COUNT", areas)}`;
    }
  })();
  if (formula.length <= EXCEL_MAX_FORMULA_CHARACTERS) return formula;
  const code = SUBTOTAL_CODES[aggregate.aggregate];
  if (code === undefined) {
    throw new Error(
      `Block "${blockId}": count() over "${aggregate.source.sheet}/${aggregate.source.table}" would read ${areas.length.toLocaleString("en-US")} record ranges between its groups, a formula longer than Excel's 8,192 characters. Count a column of a table without groupBy, or use a static value.`,
    );
  }
  return `SUBTOTAL(${code},${body})`;
}

/** Cells, merges, row heights, column widths and logos of a sheet's blocks, at their sheet positions. */
export interface RenderedBlocks {
  cells: Map<number, string[]>;
  merges: PositionedMergeRange[];
  rowHeights: Map<number, number>;
  columns: Array<{ index: number; width: number }>;
  images: WorksheetImage[];
  lastRow: number;
  lastCol: number;
}

const LOGO_PADDING_PX = 4;

export function renderSheetBlocks(params: {
  blocks: readonly PositionedBlock[];
  sources: BlockSources;
  styles: StylesCollector;
  sharedStrings: SharedStringsCollector;
  textOverflow?: TextOverflowPolicy;
}): RenderedBlocks {
  const rendered: RenderedBlocks = {
    cells: new Map(),
    merges: [],
    rowHeights: new Map(),
    columns: [],
    images: [],
    lastRow: -1,
    lastCol: -1,
  };
  const fontOfStyle = (styleIndex: number | undefined) => params.styles.fontOfStyle(styleIndex);

  for (const positioned of params.blocks) {
    const { block, grid, rowOffset, columnOffset } = positioned;
    const partStyles = block.partStyles ?? resolveBlockPartStyles(block);
    grid.rowHeights.forEach((height, row) => {
      rendered.rowHeights.set(
        rowOffset + row,
        Math.max(rendered.rowHeights.get(rowOffset + row) ?? 0, height),
      );
    });
    for (const [column, width] of grid.ownedWidths) {
      // Widths are measured as shown; the writer adds its padding back.
      rendered.columns.push({ index: columnOffset + column, width: width - COLUMN_WIDTH_PADDING });
    }
    if (block.logo) {
      rendered.images.push({
        row: rowOffset,
        column: columnOffset,
        data: block.logo.data,
        mediaType: block.logo.mediaType,
        ...(block.logo.alt ? { alt: block.logo.alt } : {}),
        size: { width: block.logo.width, height: block.logo.height },
        padding: { x: LOGO_PADDING_PX, y: LOGO_PADDING_PX },
      });
    }

    for (const cell of grid.cells) {
      let value: CellData;
      let style: CellStyle = partStyles[cell.part];
      switch (cell.part) {
        case "title":
        case "subtitle":
          value = block[cell.part]!;
          break;
        case "fieldLabel":
        case "kpiLabel":
          value = (cell.part === "fieldLabel" ? block.fields : block.kpis)[cell.index]!.label;
          break;
        case "fieldValue": {
          const field = block.fields[cell.index]!;
          value = field.value;
          style = deepMerge<CellStyle>(
            style,
            field.format ? { numFmt: field.format } : undefined,
            field.style,
          );
          break;
        }
        case "kpiValue": {
          const kpi = block.kpis[cell.index]!;
          value = isBlockAggregate(kpi.value)
            ? aggregateCell(block.id, kpi.value, block.aggregates?.get(cell.index), params.sources)
            : kpi.value;
          style = deepMerge<CellStyle>(
            style,
            kpi.format ? { numFmt: kpi.format } : undefined,
            kpi.style,
          );
          break;
        }
      }
      const styleIndex = params.styles.addStyle(style);
      const row = rowOffset + cell.row;
      const start = columnOffset + cell.col;
      const entries = rendered.cells.get(row) ?? [];
      for (let column = start; column < start + cell.span; column += 1) {
        entries.push(
          serializeCell(
            row,
            column,
            column === start ? value : null,
            params.sharedStrings,
            styleIndex,
            undefined,
            params.textOverflow,
            fontOfStyle,
          ),
        );
      }
      rendered.cells.set(row, entries);
      if (cell.span > 1) {
        rendered.merges.push({
          startRow: row,
          endRow: row,
          startCol: start,
          endCol: start + cell.span - 1,
        });
      }
    }
    rendered.lastRow = Math.max(rendered.lastRow, rowOffset + grid.height - 1);
    rendered.lastCol = Math.max(rendered.lastCol, columnOffset + grid.width - 1);
  }
  return rendered;
}
