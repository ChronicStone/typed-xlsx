import { formulaCell, FormulaError, type CellData } from "../cell-data";
import { createFormulaRangeStats, evaluateSummaryFormulaExpr } from "../formula/evaluate";
import type { FormulaExpr } from "../formula/expr";
import { serializeFormulaExpr } from "../planner/formula-serialize";
import { serializeCell } from "../ooxml/cells";
import { COLUMN_WIDTH_PADDING } from "../ooxml/worksheet-parts";
import type { SharedStringsCollector } from "../ooxml/shared-strings";
import type { StylesCollector } from "../styles/collector";
import { deepMerge } from "../styles/merge";
import type { SpreadsheetTheme } from "../styles/theme";
import type { CellStyle } from "../styles/types";
import { createFormulaTableResolver, type BoundTable } from "../workbook/internal/cross-table";
import {
  storesFormulaValues,
  type WorkbookFormulaValues,
} from "../workbook/internal/formula-values";
import type { PositionedBlock, PositionedMergeRange } from "../workbook/internal/layout";
import type { TextOverflowPolicy } from "../workbook/internal/limits";
import type { WorksheetImage } from "../workbook/types";
import type { BlockKpiCell, BlockPlan } from "./plan";
import { blockFormulaTables, describeBlockTable, parseBlockTableName } from "./refs";
import { resolveBlockPartStyles } from "./styles";

/**
 * Finds the table a KPI reads, by the sheet and table id of `refs`: the bound table formulas read,
 * or `undefined` when the workbook has no such table.
 */
export type BlockTableLookup = (sheet: string, table: string) => BoundTable | undefined;

/**
 * Prepares a sheet's blocks for layout: each KPI formula gets its formula text and the value it
 * shows, and each block the styles of its theme. The theme is the block's own, else the theme of
 * the table it is placed against (through other blocks), else the sheet's first table's.
 */
export function prepareSheetBlocks(params: {
  sheet: string;
  blocks: readonly BlockPlan[];
  tableThemes: ReadonlyMap<string, SpreadsheetTheme | undefined>;
  firstTableTheme?: SpreadsheetTheme;
  rightToLeft?: boolean;
  /** The bound tables of the workbook. Required when a KPI reads a table. */
  tables?: BlockTableLookup;
  nonce: string;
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
    const cells = new Map<number, BlockKpiCell>();
    block.kpis.forEach((kpi, index) => {
      if (!kpi.formula) return;
      cells.set(
        index,
        prepareKpiCell({
          blockId: block.id,
          index,
          sheet: params.sheet,
          expr: kpi.formula,
          bindings:
            block.kpiBindings?.get(index) ??
            bindBlockTables(block.id, params.sheet, kpi.formula, params.tables),
          nonce: params.nonce,
          formulaValues: params.formulaValues,
        }),
      );
    });
    block.kpiCells = cells;
  }
}

/** The bound table behind each table a KPI formula reads. */
export function bindBlockTables(
  blockId: string,
  currentSheet: string,
  expr: FormulaExpr<string, string>,
  tables: BlockTableLookup | undefined,
): Map<string, BoundTable> {
  const bindings = new Map<string, BoundTable>();
  for (const name of blockFormulaTables(expr)) {
    const { sheet, table } = parseBlockTableName(name);
    const bound = tables?.(sheet, table);
    if (!bound) {
      throw new Error(
        `Block "${blockId}": ${describeBlockTable(name, currentSheet)} is not a table of the workbook. Declare the table before the block.`,
      );
    }
    bindings.set(name, bound);
  }
  return bindings;
}

/** The formula and stored value of one KPI. Range placeholders are filled when the sheet is written. */
function prepareKpiCell(params: {
  blockId: string;
  index: number;
  sheet: string;
  expr: FormulaExpr<string, string>;
  bindings: ReadonlyMap<string, BoundTable>;
  nonce: string;
  formulaValues?: WorkbookFormulaValues;
}): BlockKpiCell {
  const resolver = createFormulaTableResolver({
    bindings: params.bindings,
    uses: [...params.bindings.keys()],
    nonce: params.nonce,
    describe: (name) => describeBlockTable(name, params.sheet),
  });
  let formula: string;
  try {
    formula = serializeFormulaExpr(
      params.expr,
      [],
      0,
      "report",
      undefined,
      undefined,
      undefined,
      resolver,
    );
  } catch (error) {
    if (error instanceof Error && error.name === "CrossTableError") {
      throw new Error(`Block "${params.blockId}": kpis[${params.index}]: ${error.message}`, {
        cause: error,
      });
    }
    throw error;
  }
  const value = evaluateSummaryFormulaExpr(params.expr, createFormulaRangeStats(), {
    tables: resolver.evaluator,
  });
  return {
    formula,
    value: value instanceof FormulaError ? undefined : value,
    ...(value instanceof FormulaError ? { error: value } : {}),
    // Stored when every table it reads stores formula values.
    store: [...params.bindings.values()].every((table) =>
      storesFormulaValues(params.formulaValues, table.kind),
    ),
  };
}

/** The cell a KPI formula writes, its report-table ranges filled in by `resolve`. */
function kpiFormulaCell(cell: BlockKpiCell | undefined, resolve: (formula: string) => string) {
  if (!cell) return null;
  const stored = cell.store ? (cell.error ?? cell.value) : undefined;
  return formulaCell(resolve(cell.formula), stored);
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
  /** Fills the range placeholders of KPI formulas, once every table is placed. */
  resolveFormula?: (formula: string) => string;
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
          value = kpi.formula
            ? kpiFormulaCell(block.kpiCells?.get(cell.index), (formula) => {
                try {
                  return params.resolveFormula ? params.resolveFormula(formula) : formula;
                } catch (error) {
                  if (error instanceof Error && error.name === "CrossTableError") {
                    throw new Error(`Block "${block.id}": kpis[${cell.index}]: ${error.message}`, {
                      cause: error,
                    });
                  }
                  throw error;
                }
              })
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
