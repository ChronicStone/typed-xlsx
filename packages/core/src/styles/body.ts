import type { PlannedHyperlink } from "../planner/rows";
import type { TableStyleDefaults } from "../workbook/types";
import type { StylesCollector } from "./collector";
import { withTableDefaultBodyStyle, withTableDefaultHyperlinkBodyStyle } from "./defaults";
import { isReusedCellStyle } from "./internal";
import type { CellStyle } from "./types";

// Distinct style contents remembered per column; a style function that varies per row stops
// growing the cache here and falls back to the last style seen.
const MAX_STYLE_KEYS_PER_COLUMN = 256;

export class TableBodyStyles {
  private readonly previousByColumn: Array<{ key: string; index: number }> = [];
  private readonly indexByKeyByColumn: Array<Map<string, number>> = [];
  private readonly indexByReusedStyleByColumn: Array<Map<CellStyle | undefined, number>> = [];

  constructor(
    private readonly styles: StylesCollector,
    private readonly defaults?: TableStyleDefaults,
  ) {}

  resolve(columnIndex: number, cell: { style?: CellStyle; hyperlink?: PlannedHyperlink }) {
    // Unstyled cells and styles typed-xlsx built once never change, so their identity is the key.
    if (!cell.hyperlink && (!cell.style || isReusedCellStyle(cell.style))) {
      const byStyle = (this.indexByReusedStyleByColumn[columnIndex] ??= new Map());
      let index = byStyle.get(cell.style);
      if (index === undefined) {
        index = this.styles.addStyle(withTableDefaultBodyStyle(this.defaults, cell.style));
        byStyle.set(cell.style, index);
      }
      return index;
    }

    const key = JSON.stringify([cell.style, cell.hyperlink ? [cell.hyperlink.style] : null]);
    const previous = this.previousByColumn[columnIndex];
    if (previous?.key === key) return previous.index;
    const byKey = (this.indexByKeyByColumn[columnIndex] ??= new Map());
    let index = byKey.get(key);

    if (index === undefined) {
      const style = cell.hyperlink
        ? withTableDefaultHyperlinkBodyStyle(this.defaults, cell.style, cell.hyperlink.style)
        : withTableDefaultBodyStyle(this.defaults, cell.style);
      index = this.styles.addStyle(style);
      if (byKey.size < MAX_STYLE_KEYS_PER_COLUMN) byKey.set(key, index);
    }

    this.previousByColumn[columnIndex] = { key, index };
    return index;
  }

  /** Forgets the style ids from `xfCount` on, after the styles a failed batch added were dropped. */
  forgetStylesFrom(xfCount: number) {
    const stale = (index: number) => index >= xfCount;
    this.previousByColumn.forEach((previous, column) => {
      if (previous && stale(previous.index)) delete this.previousByColumn[column];
    });
    for (const byKey of [...this.indexByKeyByColumn, ...this.indexByReusedStyleByColumn]) {
      if (!byKey) continue;
      for (const [key, index] of byKey as Map<unknown, number>)
        if (stale(index)) byKey.delete(key as never);
    }
  }
}
