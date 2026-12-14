import { isFormulaCell, type CellData } from "../cell-data";
import type { PlannedHyperlink } from "../planner/rows";
import { isRichText } from "../rich-text";
import type { TableStyleDefaults } from "../workbook/types";
import type { StylesCollector } from "./collector";
import {
  withTableDefaultBodyStyle,
  withTableDefaultHyperlinkBodyStyle,
  type RowCellValue,
  type TableCellPaddingPlan,
} from "./defaults";
import { getCellControl, isReusedCellStyle } from "./internal";
import {
  DEFAULT_CELL_PADDING,
  withCellPadding,
  type CellPadding,
  type PaddingSide,
} from "./padding";
import type { CellStyle } from "./types";
import { CellFormatLimitError } from "../workbook/internal/limits";

// Distinct style contents remembered per column; a style function that varies per row stops
// growing the cache here and falls back to the last style seen.
const MAX_STYLE_KEYS_PER_COLUMN = 256;

export class TableBodyStyles {
  private readonly previousByColumn: Array<{ key: string; index: number }> = [];
  private readonly indexByKeyByColumn: Array<Map<string, number>> = [];
  /** Style ids of styles typed-xlsx built once, by padding kind, then by style identity. */
  private readonly indexByReusedStyleByColumn: Array<
    Map<string, Map<CellStyle | undefined, number>>
  > = [];
  private readonly padding: CellPadding;

  constructor(
    private readonly styles: StylesCollector,
    private readonly defaults?: TableStyleDefaults,
    /** How formula columns pad when the file holds no cached result. */
    private readonly paddingPlan?: Pick<TableCellPaddingPlan, "formulaSide">,
    /** Column ids by index, to name the column in errors. */
    private readonly columnIds: readonly string[] = [],
  ) {
    this.padding = defaults?.cellPadding ?? DEFAULT_CELL_PADDING;
  }

  resolve(
    columnIndex: number,
    cell: {
      style?: CellStyle;
      hyperlink?: PlannedHyperlink;
      value?: CellData;
      /** The other cells of the row, which a formula's references read. */
      rowValue?: RowCellValue;
    },
  ) {
    // A formula with no cached result pads by what it references in this row.
    const formulaSide =
      this.padding && isFormulaCell(cell.value) && cell.value.value == null
        ? this.paddingPlan?.formulaSide(columnIndex, cell.rowValue)
        : undefined;
    // The padded side follows the value's type, so it is part of the key when padding is on.
    const kind = this.padding ? `${paddingKind(cell.value)}${formulaSide ?? ""}` : "";

    // Unstyled cells and styles typed-xlsx built once never change, so their identity is the key.
    if (!cell.hyperlink && (!cell.style || isReusedCellStyle(cell.style))) {
      const byKind = (this.indexByReusedStyleByColumn[columnIndex] ??= new Map());
      let byStyle = byKind.get(kind);
      if (!byStyle) {
        byStyle = new Map();
        byKind.set(kind, byStyle);
      }
      let index = byStyle.get(cell.style);
      if (index === undefined) {
        index = this.addPaddedStyle(
          columnIndex,
          withTableDefaultBodyStyle(this.defaults, cell.style),
          cell.value,
          formulaSide,
        );
        byStyle.set(cell.style, index);
      }
      return index;
    }

    const key = cell.hyperlink
      ? `${kind}\x1e${cellStyleKey(cell.style)}\x1d${cellStyleKey(cell.hyperlink.style)}`
      : `${kind}\x1e${cellStyleKey(cell.style)}`;
    const previous = this.previousByColumn[columnIndex];
    if (previous?.key === key) return previous.index;
    const byKey = (this.indexByKeyByColumn[columnIndex] ??= new Map());
    let index = byKey.get(key);

    if (index === undefined) {
      const style = cell.hyperlink
        ? withTableDefaultHyperlinkBodyStyle(this.defaults, cell.style, cell.hyperlink.style)
        : withTableDefaultBodyStyle(this.defaults, cell.style);
      index = this.addPaddedStyle(columnIndex, style, cell.value, formulaSide);
      if (byKey.size < MAX_STYLE_KEYS_PER_COLUMN) byKey.set(key, index);
    }

    this.previousByColumn[columnIndex] = { key, index };
    return index;
  }

  /** Forgets the style ids from `xfCount` on, after the styles a failed batch added were dropped. */
  forgetStylesFrom(xfCount: number) {
    const forget = <K>(byKey: Map<K, number>) => {
      for (const [key, index] of byKey) if (index >= xfCount) byKey.delete(key);
    };
    this.previousByColumn.forEach((previous, column) => {
      if (previous.index >= xfCount) delete this.previousByColumn[column];
    });
    this.indexByKeyByColumn.forEach(forget);
    for (const byKind of this.indexByReusedStyleByColumn) byKind?.forEach(forget);
  }

  private addPaddedStyle(
    columnIndex: number,
    style: CellStyle,
    value: CellData | undefined,
    formulaSide: PaddingSide | undefined,
  ) {
    try {
      return this.styles.addStyle(withCellPadding(style, this.padding, value ?? null, formulaSide));
    } catch (error) {
      const columnId = this.columnIds[columnIndex];
      if (error instanceof CellFormatLimitError && !error.columnId && columnId) {
        throw new CellFormatLimitError(columnId);
      }
      throw error;
    }
  }
}

function paddingKind(value: CellData | undefined): string {
  if (value === null || value === undefined) return "e";
  if (typeof value === "string" || isRichText(value)) return "s";
  if (typeof value === "number" || value instanceof Date) return "n";
  if (typeof value === "boolean") return "b";
  // A formula: its cached value decides, or what it references when there is none.
  const cached = value.value;
  return cached === null || cached === undefined ? "f" : `f${paddingKind(cached)}`;
}

function colorStyleKey(color: import("./types").ColorStyle | undefined): string {
  if (color === undefined) return "";
  return typeof color === "string" ? `s:${color}` : `r:${color.rgb}`;
}

function borderSideKey(side: import("./types").BorderSideStyle | undefined): string {
  if (!side) return "";
  return `${side.style ?? ""}\x1f${colorStyleKey(side.color)}`;
}

/** Structural cache key for a `CellStyle`, avoiding per-cell `JSON.stringify` allocations. */
function cellStyleKey(style: CellStyle | undefined): string {
  if (!style) return "";
  const f = style.font;
  const fill = style.fill;
  const b = style.border;
  const a = style.alignment;
  const p = style.protection;
  const c = getCellControl(style);
  let out = style.numFmt ?? "";
  if (f) {
    out += `\x1eF${f.name ?? ""}\x1f${f.size ?? ""}\x1f${f.bold ? 1 : 0}${f.italic ? 1 : 0}${f.underline ? 1 : 0}${f.strike ? 1 : 0}\x1f${colorStyleKey(f.color)}`;
  }
  if (fill) {
    out += `\x1eL${colorStyleKey(fill.color)}`;
  }
  if (b) {
    out += `\x1eB${borderSideKey(b.top)}\x1f${borderSideKey(b.right)}\x1f${borderSideKey(b.bottom)}\x1f${borderSideKey(b.left)}`;
  }
  if (a) {
    out += `\x1eA${a.horizontal ?? ""}\x1f${a.vertical ?? ""}\x1f${a.wrapText ? 1 : 0}${a.shrinkToFit ? 1 : 0}\x1f${a.textRotation ?? ""}\x1f${a.indent ?? ""}\x1f${a.readingOrder ?? ""}`;
  }
  if (p) {
    out += `\x1eP${p.locked === undefined ? "" : p.locked ? 1 : 0}${p.hidden === undefined ? "" : p.hidden ? 1 : 0}`;
  }
  if (c) {
    out += `\x1eC${c}`;
  }
  return out;
}
