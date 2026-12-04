import type { CellStyle } from "./types";

export const CELL_CONTROL_STYLE_KEY = "__typedXlsxCellControl" as const;

export type CellControlKind = "checkbox";

export type InternalCellStyle = CellStyle & {
  [CELL_CONTROL_STYLE_KEY]?: CellControlKind;
};

export function withCellControl(
  style: CellStyle | undefined,
  cellControl: CellControlKind,
): InternalCellStyle {
  return {
    ...(style ?? {}),
    [CELL_CONTROL_STYLE_KEY]: cellControl,
  };
}

const reusedCellStyles = new WeakSet<CellStyle>();

/**
 * Marks a style that typed-xlsx built once for a column or a badge variant and never changes, so
 * writers can look it up by identity instead of by content.
 */
export function reuseCellStyle<TStyle extends CellStyle>(style: TStyle): TStyle {
  reusedCellStyles.add(style);
  return style;
}

export function isReusedCellStyle(style: CellStyle) {
  return reusedCellStyles.has(style);
}

export function getCellControl(style?: CellStyle) {
  return (style as InternalCellStyle | undefined)?.[CELL_CONTROL_STYLE_KEY];
}
