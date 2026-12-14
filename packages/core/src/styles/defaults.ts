import type { BorderStyle, CellStyle } from "./types";
import { deepMerge } from "./merge";
import { colorHex } from "./color";
import type { TableStyleDefault, TableStyleDefaults, TableStylePreset } from "../workbook/types";
import type { SpreadsheetTheme } from "./theme";
import type { CellData } from "../cell-data";
import {
  DEFAULT_CELL_PADDING,
  cellPaddingWidth,
  formulaPaddingSide,
  numberFormatPaddingSide,
  valuePaddingSide,
  withCellPadding,
  type PaddingSide,
} from "./padding";
import { getTableFormulaExpr } from "../planner/cells";
import type { ResolvedColumn } from "../planner/rows";
import type { SchemaContext } from "../schema/builder";

export const THIN_BORDER_STYLE: BorderStyle = {
  top: { style: "thin", color: { rgb: "000000" } },
  right: { style: "thin", color: { rgb: "000000" } },
  bottom: { style: "thin", color: { rgb: "000000" } },
  left: { style: "thin", color: { rgb: "000000" } },
};

export const THICK_BORDER_STYLE: BorderStyle = {
  top: { style: "medium", color: { rgb: "000000" } },
  right: { style: "medium", color: { rgb: "000000" } },
  bottom: { style: "medium", color: { rgb: "000000" } },
  left: { style: "medium", color: { rgb: "000000" } },
};

const DEFAULT_BODY_STYLE: CellStyle = {
  border: THIN_BORDER_STYLE,
  alignment: {
    vertical: "center",
  },
};

const DEFAULT_HEADER_STYLE: CellStyle = {
  font: {
    bold: true,
    color: { rgb: "1E3A8A" },
  },
  fill: {
    color: { rgb: "DBEAFE" },
  },
  border: THICK_BORDER_STYLE,
  alignment: {
    horizontal: "center",
    vertical: "center",
  },
};

// The classic theme's `rowGroupHeader` and `rowGroupSubtotal` slots, for tables with no theme.
const DEFAULT_ROW_GROUP_HEADER_STYLE: CellStyle = {
  font: { bold: true, color: { rgb: "1E3A8A" } },
  fill: { color: { rgb: "D0D9FE" } },
  border: THIN_BORDER_STYLE,
  alignment: { vertical: "center" },
};

const DEFAULT_ROW_GROUP_SUBTOTAL_STYLE: CellStyle = {
  font: { bold: true, color: { rgb: "334155" } },
  border: THIN_BORDER_STYLE,
  alignment: { vertical: "center" },
};

const DEFAULT_SUMMARY_STYLE: CellStyle = {
  border: THIN_BORDER_STYLE,
  fill: {
    color: { rgb: "E9E9E9" },
  },
  font: {
    bold: true,
  },
  alignment: {
    vertical: "center",
  },
};

const DEFAULT_HYPERLINK_STYLE: CellStyle = {
  font: {
    color: { rgb: "0563C1" },
    underline: true,
  },
};

const PRESET_STYLES: Record<TableStylePreset, CellStyle> = {
  "header.accent": {
    fill: { color: { rgb: "DBEAFE" } },
    font: { bold: true, color: { rgb: "1E3A8A" } },
  },
  "header.inverse": {
    fill: { color: { rgb: "0F172A" } },
    font: { bold: true, color: { rgb: "F8FAFC" } },
  },
  "summary.subtle": {
    fill: { color: { rgb: "E2E8F0" } },
    font: { bold: true, color: { rgb: "334155" } },
  },
  "cell.input": {
    fill: { color: { rgb: "FEF3C7" } },
    font: { color: { rgb: "854D0E" }, bold: true },
  },
  "cell.locked": {
    fill: { color: { rgb: "F8FAFC" } },
    font: { color: { rgb: "64748B" } },
  },
  "cell.hidden": {
    fill: { color: { rgb: "F1F5F9" } },
    font: { color: { rgb: "475569" }, italic: true },
  },
};

function resolveTableStyleDefault(value?: CellStyle | TableStyleDefault) {
  if (!value) return undefined;
  if (!("preset" in value) && !("style" in value)) {
    return value as CellStyle;
  }

  return deepMerge<CellStyle>(value.preset ? PRESET_STYLES[value.preset] : undefined, value.style);
}

export function resolveTableStyleDefaultsWithTheme(params?: {
  schemaTheme?: SpreadsheetTheme;
  tableTheme?: SpreadsheetTheme;
  defaults?: TableStyleDefaults;
  /** The table sits on a right-to-left sheet. */
  rightToLeft?: boolean;
}) {
  const schemaDefaults = params?.schemaTheme
    ? tableDefaultsFromTheme(params.schemaTheme)
    : undefined;
  const tableDefaults = params?.tableTheme ? tableDefaultsFromTheme(params.tableTheme) : undefined;
  return deepMerge<TableStyleDefaults>(
    schemaDefaults,
    tableDefaults,
    params?.defaults,
    // Padding writes `horizontal="left"` or `"right"`, which mean the physical edges. On a
    // right-to-left sheet that puts text on the wrong side, so padding stays off there.
    params?.rightToLeft ? { cellPadding: 0 } : undefined,
  );
}

function isUnlocked(style?: CellStyle) {
  return style?.protection?.locked === false;
}

function isHidden(style?: CellStyle) {
  return style?.protection?.hidden === true;
}

function resolveCellStateDefaults(defaults: TableStyleDefaults | undefined, style?: CellStyle) {
  if (!defaults?.cells) return undefined;

  const stateStyle = isHidden(style)
    ? defaults.cells.hidden
    : isUnlocked(style)
      ? defaults.cells.unlocked
      : defaults.cells.locked;

  return deepMerge<CellStyle>(
    resolveTableStyleDefault(defaults.cells.base),
    resolveTableStyleDefault(stateStyle),
  );
}

export function withDefaultBodyStyle(style?: CellStyle) {
  return deepMerge<CellStyle>(DEFAULT_BODY_STYLE, style);
}

export function withTableDefaultBodyStyle(defaults?: TableStyleDefaults, style?: CellStyle) {
  return deepMerge<CellStyle>(DEFAULT_BODY_STYLE, resolveCellStateDefaults(defaults, style), style);
}

export function withDefaultHyperlinkBodyStyle(style?: CellStyle, hyperlinkStyle?: CellStyle) {
  return deepMerge<CellStyle>(DEFAULT_BODY_STYLE, DEFAULT_HYPERLINK_STYLE, style, hyperlinkStyle);
}

export function withTableDefaultHyperlinkBodyStyle(
  defaults?: TableStyleDefaults,
  style?: CellStyle,
  hyperlinkStyle?: CellStyle,
) {
  return deepMerge<CellStyle>(
    DEFAULT_BODY_STYLE,
    resolveCellStateDefaults(defaults, style),
    resolveTableStyleDefault(defaults?.cells?.hyperlink),
    DEFAULT_HYPERLINK_STYLE,
    style,
    hyperlinkStyle,
  );
}

export function withDefaultHeaderStyle(style?: CellStyle) {
  return deepMerge<CellStyle>(DEFAULT_HEADER_STYLE, style);
}

export function withTableDefaultHeaderStyle(defaults?: TableStyleDefaults, style?: CellStyle) {
  return deepMerge<CellStyle>(
    DEFAULT_HEADER_STYLE,
    resolveTableStyleDefault(defaults?.header),
    style,
  );
}

export function withTableDefaultTitleStyle(defaults?: TableStyleDefaults, style?: CellStyle) {
  return deepMerge<CellStyle>(
    DEFAULT_HEADER_STYLE,
    resolveTableStyleDefault(defaults?.title),
    style,
  );
}

export function withTableDefaultGroupHeaderStyle(defaults?: TableStyleDefaults, style?: CellStyle) {
  return deepMerge<CellStyle>(
    DEFAULT_HEADER_STYLE,
    resolveTableStyleDefault(defaults?.groupHeader),
    style,
  );
}

export function withTableDefaultGroupHeaderFillerStyle(
  defaults?: TableStyleDefaults,
  style?: CellStyle,
) {
  const groupHeaderStyle = deepMerge<CellStyle>(
    DEFAULT_HEADER_STYLE,
    resolveTableStyleDefault(defaults?.groupHeaderFiller),
    resolveTableStyleDefault(defaults?.groupHeader),
    style,
  );

  return deepMerge<CellStyle>(groupHeaderStyle, {
    fill: {
      color: {
        rgb: lightenRgb(colorHex(groupHeaderStyle.fill?.color) ?? "DBEAFE", 0.16),
      },
    },
  });
}

export function withDefaultSummaryStyle(style?: CellStyle) {
  return deepMerge<CellStyle>(DEFAULT_SUMMARY_STYLE, style);
}

export function withTableDefaultSummaryStyle(defaults?: TableStyleDefaults, style?: CellStyle) {
  return deepMerge<CellStyle>(
    DEFAULT_SUMMARY_STYLE,
    resolveTableStyleDefault(defaults?.summary),
    style,
  );
}

/** Style of a `groupBy` label row's cells: the theme slot, then the level's own style. */
export function withTableDefaultRowGroupHeaderStyle(
  defaults?: TableStyleDefaults,
  style?: CellStyle,
) {
  return deepMerge<CellStyle>(
    DEFAULT_ROW_GROUP_HEADER_STYLE,
    resolveTableStyleDefault(defaults?.rowGroupHeader),
    style,
  );
}

/**
 * Style of a `groupBy` subtotal cell: the theme slot, the summary's own style (its number format
 * included), then the level's style.
 */
export function withTableDefaultRowGroupSubtotalStyle(
  defaults?: TableStyleDefaults,
  summaryStyle?: CellStyle,
  style?: CellStyle,
) {
  return deepMerge<CellStyle>(
    DEFAULT_ROW_GROUP_SUBTOTAL_STYLE,
    resolveTableStyleDefault(defaults?.rowGroupSubtotal),
    summaryStyle,
    style,
  );
}

/** Adds the table's cell padding to a resolved style, from the value the cell holds. */
export function withTableCellPadding(
  defaults: TableStyleDefaults | undefined,
  style: CellStyle,
  value: CellData,
) {
  return withCellPadding(style, defaults?.cellPadding ?? DEFAULT_CELL_PADDING, value);
}

/**
 * Value a summary cell's padding is decided from. A formula summary has no value until Excel
 * computes it, and summary formulas aggregate numbers, so it is padded like a number.
 */
export function summaryPaddingValue(value: CellData | undefined): CellData {
  return value ?? 0;
}

/** Value of a cell in the same row, by column index, for formulas that reference it. */
export type RowCellValue = (columnIndex: number) => CellData | undefined;

/** How a table pads its body cells: the side formula results take and the extra column width. */
export interface TableCellPaddingPlan {
  /**
   * Side a formula column's result pads on in one row, when the file holds no cached result. A
   * reference to another column takes the side of the value that row holds there.
   */
  formulaSide(columnIndex: number, rowValue: RowCellValue | undefined): PaddingSide | undefined;
  /** Extra auto width, by column id, that padding takes in the column's body cells. */
  widths: Map<string, number>;
}

const NO_FORMULA_SIDE = () => undefined;

/** Reads, once per table, how formula columns pad and the width padding takes in each column. */
export function resolveTableCellPadding(
  defaults: TableStyleDefaults | undefined,
  columns: ReadonlyArray<ResolvedColumn<any>>,
  ctx: SchemaContext | undefined,
): TableCellPaddingPlan {
  const padding = defaults?.cellPadding ?? DEFAULT_CELL_PADDING;
  const widths = new Map<string, number>();
  if (!padding) return { formulaSide: NO_FORMULA_SIDE, widths };

  const indexById = new Map(columns.map((column, index) => [column.id, index]));
  const exprs = columns.map((column) =>
    column.formula ? readFormulaExpr(columns, column, ctx) : undefined,
  );
  const numFmtOf = (index: number) => {
    const style = columns[index]?.style;
    return typeof style === "object" && style !== null ? style.numFmt : undefined;
  };
  // The side a column's value pads on in a row: its value's type, else what its formula gives,
  // else its number format. `seen` stops a formula that reaches itself through references.
  const columnSide = (
    index: number,
    rowValue: RowCellValue | undefined,
    seen: ReadonlySet<number>,
  ): PaddingSide | undefined => {
    const fromValue = valuePaddingSide(rowValue?.(index));
    if (fromValue) return fromValue;
    const expr = exprs[index];
    if (expr && !seen.has(index)) {
      const next = new Set(seen).add(index);
      const fromFormula = formulaPaddingSide(expr, (columnId) => {
        const referenced = indexById.get(columnId);
        return referenced === undefined ? undefined : columnSide(referenced, rowValue, next);
      });
      if (fromFormula) return fromFormula;
    }
    return numberFormatPaddingSide(numFmtOf(index));
  };

  columns.forEach((column, columnIndex) => {
    const columnStyle =
      typeof column.style === "object" && column.style !== null ? column.style : undefined;
    // Rows are not known yet: a formula column is sized for padding unless it gives booleans.
    const formulaSide = exprs[columnIndex]
      ? columnSide(columnIndex, undefined, new Set())
      : undefined;
    const width = cellPaddingWidth(
      padding,
      withTableDefaultBodyStyle(defaults, columnStyle),
      formulaSide,
    );
    if (width > 0) widths.set(column.id, width);
  });

  const staticFormulaSides = exprs.map((expr) => (expr ? formulaPaddingSide(expr) : undefined));

  return {
    formulaSide(columnIndex, rowValue) {
      if (!exprs[columnIndex]) return undefined;
      const staticSide = staticFormulaSides[columnIndex];
      if (staticSide !== undefined) return staticSide;
      // The cell's own value is the formula, so the row lookup skips it and reads its expression.
      const otherCells: RowCellValue | undefined = rowValue
        ? (index) => (index === columnIndex ? undefined : rowValue(index))
        : undefined;
      return columnSide(columnIndex, otherCells, new Set());
    },
    widths,
  };
}

function readFormulaExpr(
  columns: ReadonlyArray<ResolvedColumn<any>>,
  column: ResolvedColumn<any>,
  ctx: SchemaContext | undefined,
) {
  try {
    // The same cached expression the rows are written from, so the formula is built once per table.
    return getTableFormulaExpr(columns as ResolvedColumn<any>[], column, column.formula!, ctx);
  } catch {
    // A formula that cannot be built fails when its cells are planned, with its own error.
    return undefined;
  }
}

export function tableDefaultsFromTheme(theme: SpreadsheetTheme): TableStyleDefaults {
  return {
    cellPadding: theme.cellPadding,
    title: theme.slot("title"),
    groupHeader: theme.slot("groupHeader"),
    groupHeaderFiller: theme.slot("groupHeaderFiller"),
    header: theme.slot("header"),
    summary: theme.slot("summary"),
    rowGroupHeader: theme.slot("rowGroupHeader"),
    rowGroupSubtotal: theme.slot("rowGroupSubtotal"),
    cells: {
      base: theme.slot("cellBase"),
      hyperlink: theme.slot("hyperlink"),
      unlocked: theme.slot("cellUnlocked"),
      locked: theme.slot("cellLocked"),
      hidden: theme.slot("cellHidden"),
    },
    sparkline: {
      colors: {
        series: theme.tokens.colors.sparklineSeries,
        markers: theme.tokens.colors.sparklineMarkers,
        first: theme.tokens.colors.sparklineFirst,
        last: theme.tokens.colors.sparklineLast,
        high: theme.tokens.colors.sparklineHigh,
        low: theme.tokens.colors.sparklineLow,
        negative: theme.tokens.colors.sparklineNegative,
        axis: theme.tokens.colors.sparklineAxis,
      },
    },
    dataBar: {
      color: theme.tokens.colors.dataBar,
      negativeColor: theme.tokens.colors.dataBarNegative,
      axisColor: theme.tokens.colors.dataBarAxis,
    },
    colorScale: {
      low: theme.tokens.colors.colorScaleLow,
      mid: theme.tokens.colors.colorScaleMid,
      high: theme.tokens.colors.colorScaleHigh,
    },
  };
}

function lightenRgb(rgb: string, amount: number) {
  const normalized = rgb.replace(/^#/, "").toUpperCase();
  if (!/^[0-9A-F]{6}$/.test(normalized) && !/^[0-9A-F]{8}$/.test(normalized)) {
    return rgb;
  }

  const alpha = normalized.length === 8 ? normalized.slice(0, 2) : "";
  const offset = normalized.length === 8 ? 2 : 0;
  const channels = [0, 2, 4].map((index) =>
    Number.parseInt(normalized.slice(offset + index, offset + index + 2), 16),
  );

  const lightened = channels
    .map((channel) => Math.round(channel + (255 - channel) * amount))
    .map((channel) => channel.toString(16).padStart(2, "0").toUpperCase())
    .join("");

  return `${alpha}${lightened}`;
}
