/**
 * A hex color: `"16A34A"` or `"#16A34A"`. Eight digits put the alpha channel first (`"FF16A34A"`).
 * In a column's `style`, `headerStyle`, `dataBar` and `colorScale`, a literal that is not hex is a
 * type error; anywhere else it throws when the file is built.
 */
export type HexColor = string;

/** @deprecated Write the hex string itself, `"16A34A"`. `{ rgb }` still works in 6.x. */
export interface RgbColor {
  rgb: string;
}

/** A color in a cell style, a data bar, a color scale or a tab: a {@link HexColor}. */
export type ColorStyle = HexColor | RgbColor;

export interface FontStyle {
  name?: string;
  size?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  color?: ColorStyle;
}

export interface BorderSideStyle {
  color?: ColorStyle;
  style?:
    | "thin"
    | "medium"
    | "thick"
    | "dotted"
    | "dashed"
    | "double"
    | "hair"
    | "dashDot"
    | "dashDotDot";
}

export interface BorderStyle {
  top?: BorderSideStyle;
  right?: BorderSideStyle;
  bottom?: BorderSideStyle;
  left?: BorderSideStyle;
}

export interface FillStyle {
  color?: ColorStyle;
}

export interface AlignmentStyle {
  horizontal?: "left" | "center" | "right" | "fill" | "justify";
  vertical?: "top" | "center" | "bottom" | "justify";
  wrapText?: boolean;
  shrinkToFit?: boolean;
  textRotation?: number;
  indent?: number;
  readingOrder?: "ltr" | "rtl" | "context";
}

export interface CellProtectionStyle {
  locked?: boolean;
  hidden?: boolean;
}

export interface CellStyle {
  font?: FontStyle;
  fill?: FillStyle;
  border?: BorderStyle;
  alignment?: AlignmentStyle;
  numFmt?: string;
  protection?: CellProtectionStyle;
}
