import { colorHex, toArgbColor } from "./color";
import type { ColorStyle } from "./types";

/**
 * A data bar drawn in each cell of a numeric column, sized by the cell's value (Excel's "Data
 * Bars" conditional format).
 */
export interface DataBarOptions {
  /** Bar color. Default: the theme's `dataBar` color, Excel's blue `638EC6`. */
  color?: ColorStyle;
  /** Color of bars for negative values. Default: the theme's `dataBarNegative`, `FF0000`. */
  negativeColor?: ColorStyle;
  /** Value drawn as an empty bar. Default: Excel's automatic minimum (0, or the lowest negative). */
  min?: number;
  /** Value drawn as a full bar. Default: the highest value in the column. */
  max?: number;
  /** Fill that fades to white, as in Excel 2007. Default: `false`, a solid fill. */
  gradient?: boolean;
  /** Show only the bar and hide the number. Default: `false`. */
  barOnly?: boolean;
}

/** Excel's own color scales, by the colors they run through from low to high. */
export type ThreeColorScalePreset = "red-yellow-green" | "green-yellow-red";
export type TwoColorScalePreset = "white-green" | "white-red" | "green-white" | "red-white";

/**
 * A fill that shades each cell of a numeric column by its value, from the lowest to the highest
 * (Excel's "Color Scales" conditional format).
 */
export interface ColorScaleOptions {
  /**
   * Two colors (low, high) or three (low, middle, high), or one of Excel's presets. Default: the
   * theme's `colorScaleLow`, `colorScaleMid` and `colorScaleHigh` (Excel's red, yellow and green).
   */
  colors?:
    | ThreeColorScalePreset
    | TwoColorScalePreset
    | readonly [ColorStyle, ColorStyle]
    | readonly [ColorStyle, ColorStyle, ColorStyle];
  /** Value that gets the low color. Default: the lowest value in the column. */
  min?: number;
  /** Value that gets the middle color, with three colors. Default: the 50th percentile. */
  mid?: number;
  /** Value that gets the high color. Default: the highest value in the column. */
  max?: number;
}

/** Excel's built-in icon sets with three icons, by what they show. */
export type ThreeIconSet =
  | "3-arrows"
  | "3-arrows-gray"
  | "3-flags"
  | "3-traffic-lights"
  | "3-traffic-lights-rimmed"
  | "3-signs"
  | "3-symbols-circled"
  | "3-symbols"
  | "3-stars"
  | "3-triangles";
/** Excel's built-in icon sets with four icons. */
export type FourIconSet =
  | "4-arrows"
  | "4-arrows-gray"
  | "4-red-to-black"
  | "4-ratings"
  | "4-traffic-lights";
/** Excel's built-in icon sets with five icons. */
export type FiveIconSet = "5-arrows" | "5-arrows-gray" | "5-ratings" | "5-quarters" | "5-boxes";
export type IconSetName = ThreeIconSet | FourIconSet | FiveIconSet;

/** How `steps` are read: cell values, percents of the column's range, or percentiles. */
export type IconSetUnit = "number" | "percent" | "percentile";

interface IconSetCommonOptions {
  /** Show only the icon and hide the number. Default: `false`. */
  iconOnly?: boolean;
  /** Swap the icons, so the first one goes to the highest values. Default: `false`. */
  reverse?: boolean;
}

/**
 * An icon in each body cell, chosen by the cell's value (Excel's "Icon Sets" conditional format).
 * Numeric columns only. The column's types check the set name, the number of steps and the unit
 * on each key, so a mistake is reported on the key at fault rather than on the whole column.
 */
export interface IconSetInput extends IconSetCommonOptions {
  /** One of Excel's built-in sets: `"3-arrows"`, `"4-ratings"`, `"5-quarters"`… */
  icons: IconSetName | (string & {});
  /**
   * Where each icon after the first starts, lowest first: one entry fewer than the set has icons.
   * A value at or above a step gets that step's icon. Default: Excel's even split of the column's
   * range (thirds, quarters or fifths, in percent).
   */
  steps?: readonly number[];
  /**
   * How `steps` are read: cell values, percents of the column's range, or percentiles. Default:
   * `"number"` with `steps`, `"percent"` without.
   */
  unit?: IconSetUnit;
}

/** Excel's name of each set, and whether it only exists in Excel 2010's extension. */
const ICON_SETS: Record<IconSetName, { excel: string; count: 3 | 4 | 5; x14?: true }> = {
  "3-arrows": { excel: "3Arrows", count: 3 },
  "3-arrows-gray": { excel: "3ArrowsGray", count: 3 },
  "3-flags": { excel: "3Flags", count: 3 },
  "3-traffic-lights": { excel: "3TrafficLights1", count: 3 },
  "3-traffic-lights-rimmed": { excel: "3TrafficLights2", count: 3 },
  "3-signs": { excel: "3Signs", count: 3 },
  "3-symbols-circled": { excel: "3Symbols", count: 3 },
  "3-symbols": { excel: "3Symbols2", count: 3 },
  "3-stars": { excel: "3Stars", count: 3, x14: true },
  "3-triangles": { excel: "3Triangles", count: 3, x14: true },
  "4-arrows": { excel: "4Arrows", count: 4 },
  "4-arrows-gray": { excel: "4ArrowsGray", count: 4 },
  "4-red-to-black": { excel: "4RedToBlack", count: 4 },
  "4-ratings": { excel: "4Rating", count: 4 },
  "4-traffic-lights": { excel: "4TrafficLights", count: 4 },
  "5-arrows": { excel: "5Arrows", count: 5 },
  "5-arrows-gray": { excel: "5ArrowsGray", count: 5 },
  "5-ratings": { excel: "5Rating", count: 5 },
  "5-quarters": { excel: "5Quarters", count: 5 },
  "5-boxes": { excel: "5Boxes", count: 5, x14: true },
};

/** Excel's default thresholds: an even split of the range, in percent. */
const DEFAULT_ICON_STEPS: Record<3 | 4 | 5, number[]> = {
  3: [33, 67],
  4: [25, 50, 75],
  5: [20, 40, 60, 80],
};

/** Theme colors a data bar or color scale uses when it sets none. */
export interface VisualFormatDefaults {
  dataBar?: { color?: string; negativeColor?: string; axisColor?: string };
  colorScale?: { low?: string; mid?: string; high?: string };
}

/** Excel's defaults, also the default theme's tokens. */
export const EXCEL_VISUAL_FORMAT_COLORS = {
  dataBar: "638EC6",
  dataBarNegative: "FF0000",
  dataBarAxis: "000000",
  colorScaleLow: "F8696B",
  colorScaleMid: "FFEB84",
  colorScaleHigh: "63BE7B",
} as const;

const WHITE = "FCFCFF";
const PRESETS: Record<ThreeColorScalePreset | TwoColorScalePreset, string[]> = {
  "red-yellow-green": ["F8696B", "FFEB84", "63BE7B"],
  "green-yellow-red": ["63BE7B", "FFEB84", "F8696B"],
  "white-green": [WHITE, "63BE7B"],
  "white-red": [WHITE, "F8696B"],
  "green-white": ["63BE7B", WHITE],
  "red-white": ["F8696B", WHITE],
};

interface ColorScaleStop {
  type: "min" | "max" | "num" | "percentile";
  value?: number;
  /** ARGB. */
  color: string;
}

/** A column's data bar or color scale, with colors resolved. Written after its expression rules. */
export type ResolvedVisualFormat =
  | { kind: "colorScale"; stops: ColorScaleStop[] }
  | {
      kind: "iconSet";
      /** Excel's name, such as `3Arrows`. */
      iconSet: string;
      /** Only in Excel 2010's extension: written there, with no 2007 rule. */
      x14: boolean;
      /** One per icon, the first at the lowest value. */
      thresholds: Array<{ type: "num" | "percent" | "percentile"; value: number }>;
      iconOnly: boolean;
      reverse: boolean;
    }
  | {
      kind: "dataBar";
      min?: number;
      max?: number;
      /** ARGB colors. */
      color: string;
      negativeColor: string;
      axisColor: string;
      gradient: boolean;
      barOnly: boolean;
    };

/** Throws on options Excel would reject or draw as nonsense, naming the column. */
export function assertVisualFormatOptions(
  columnId: string,
  options: { dataBar?: DataBarOptions; colorScale?: ColorScaleOptions; iconSet?: IconSetInput },
) {
  const check = (key: string, values: Array<[string, number | undefined]>) => {
    for (const [name, value] of values) {
      if (value !== undefined && !Number.isFinite(value)) {
        throw new Error(
          `Column '${columnId}': ${key}.${name} is ${String(value)}. Use a finite number, or leave it out for Excel's automatic value.`,
        );
      }
    }
    const defined = values.filter((entry): entry is [string, number] => entry[1] !== undefined);
    for (let index = 1; index < defined.length; index += 1) {
      const [lowName, low] = defined[index - 1]!;
      const [highName, high] = defined[index]!;
      if (low >= high) {
        throw new Error(
          `Column '${columnId}': ${key}.${lowName} (${low}) must be below ${key}.${highName} (${high}).`,
        );
      }
    }
  };

  if (options.dataBar) {
    check("dataBar", [
      ["min", options.dataBar.min],
      ["max", options.dataBar.max],
    ]);
  }

  if (options.colorScale) {
    const { colors } = options.colorScale;
    if (Array.isArray(colors) && colors.length !== 2 && colors.length !== 3) {
      throw new Error(
        `Column '${columnId}': colorScale.colors has ${colors.length} colors. Give two (low, high) or three (low, middle, high).`,
      );
    }
    if (
      options.colorScale.mid !== undefined &&
      (Array.isArray(colors)
        ? colors.length === 2
        : typeof colors === "string" && !(colors in THREE))
    ) {
      throw new Error(
        `Column '${columnId}': colorScale.mid sets the middle color, and these colors have none. Use three colors, or remove mid.`,
      );
    }
    check("colorScale", [
      ["min", options.colorScale.min],
      ["mid", options.colorScale.mid],
      ["max", options.colorScale.max],
    ]);
  }

  if (options.iconSet) assertIconSetOptions(columnId, options.iconSet);
}

function assertIconSetOptions(columnId: string, iconSet: IconSetInput) {
  const set = ICON_SETS[iconSet.icons as IconSetName];
  if (!set) {
    throw new Error(
      `Column '${columnId}': iconSet.icons is ${JSON.stringify(iconSet.icons)}. Use one of ${Object.keys(ICON_SETS).join(", ")}.`,
    );
  }
  const unit = iconSet.unit;
  if (unit !== undefined && unit !== "number" && unit !== "percent" && unit !== "percentile") {
    throw new Error(
      `Column '${columnId}': iconSet.unit is ${JSON.stringify(unit)}. Use "number", "percent" or "percentile".`,
    );
  }
  const steps = iconSet.steps as readonly number[] | undefined;
  if (steps === undefined) {
    if (unit === "number") {
      throw new Error(
        `Column '${columnId}': iconSet.unit "number" needs steps, the values where each icon starts.`,
      );
    }
    return;
  }
  if (!Array.isArray(steps) || steps.length !== set.count - 1) {
    throw new Error(
      `Column '${columnId}': iconSet "${iconSet.icons}" has ${set.count} icons, so steps takes ${set.count - 1} values (where each icon after the first starts), not ${Array.isArray(steps) ? steps.length : String(steps)}.`,
    );
  }
  steps.forEach((step, index) => {
    if (typeof step !== "number" || !Number.isFinite(step)) {
      throw new Error(
        `Column '${columnId}': iconSet.steps[${index}] is ${String(step)}. Use a finite number.`,
      );
    }
    if (index > 0 && step <= steps[index - 1]!) {
      throw new Error(
        `Column '${columnId}': iconSet.steps must go up: ${steps[index - 1]} is followed by ${step}.`,
      );
    }
  });
}

const THREE: Record<ThreeColorScalePreset, true> = {
  "red-yellow-green": true,
  "green-yellow-red": true,
};

/**
 * The column's color scale, data bar, then icon set, in the order they are written after its other
 * rules.
 */
export function resolveVisualFormats(
  column: { dataBar?: DataBarOptions; colorScale?: ColorScaleOptions; iconSet?: IconSetInput },
  defaults: VisualFormatDefaults | undefined,
): ResolvedVisualFormat[] {
  const formats: ResolvedVisualFormat[] = [];

  if (column.colorScale) {
    const scale = column.colorScale;
    const colors =
      scale.colors === undefined
        ? [
            defaults?.colorScale?.low ?? EXCEL_VISUAL_FORMAT_COLORS.colorScaleLow,
            defaults?.colorScale?.mid ?? EXCEL_VISUAL_FORMAT_COLORS.colorScaleMid,
            defaults?.colorScale?.high ?? EXCEL_VISUAL_FORMAT_COLORS.colorScaleHigh,
          ]
        : typeof scale.colors === "string"
          ? PRESETS[scale.colors]
          : scale.colors.map((color) => colorHex(color));
    const argb = colors.map(toArgbColor);
    const low: ColorScaleStop =
      scale.min === undefined
        ? { type: "min", color: argb[0]! }
        : { type: "num", value: scale.min, color: argb[0]! };
    const high: ColorScaleStop =
      scale.max === undefined
        ? { type: "max", color: argb[argb.length - 1]! }
        : { type: "num", value: scale.max, color: argb[argb.length - 1]! };
    const stops =
      argb.length === 3
        ? [
            low,
            scale.mid === undefined
              ? { type: "percentile" as const, value: 50, color: argb[1]! }
              : { type: "num" as const, value: scale.mid, color: argb[1]! },
            high,
          ]
        : [low, high];
    formats.push({ kind: "colorScale", stops });
  }

  if (column.dataBar) {
    const bar = column.dataBar;
    formats.push({
      kind: "dataBar",
      ...(bar.min === undefined ? {} : { min: bar.min }),
      ...(bar.max === undefined ? {} : { max: bar.max }),
      color: toArgbColor(
        colorHex(bar.color) ?? defaults?.dataBar?.color ?? EXCEL_VISUAL_FORMAT_COLORS.dataBar,
      ),
      negativeColor: toArgbColor(
        colorHex(bar.negativeColor) ??
          defaults?.dataBar?.negativeColor ??
          EXCEL_VISUAL_FORMAT_COLORS.dataBarNegative,
      ),
      axisColor: toArgbColor(
        defaults?.dataBar?.axisColor ?? EXCEL_VISUAL_FORMAT_COLORS.dataBarAxis,
      ),
      gradient: bar.gradient ?? false,
      barOnly: bar.barOnly ?? false,
    });
  }

  if (column.iconSet) {
    const iconSet = column.iconSet;
    const set = ICON_SETS[iconSet.icons as IconSetName];
    const steps = (iconSet.steps as readonly number[] | undefined) ?? DEFAULT_ICON_STEPS[set.count];
    const unit = iconSet.unit ?? (iconSet.steps ? "number" : "percent");
    const type: "num" | "percent" | "percentile" = unit === "number" ? "num" : unit;
    formats.push({
      kind: "iconSet",
      iconSet: set.excel,
      x14: set.x14 === true,
      // The first icon starts at the lowest value: 0 percent, whatever the unit of the steps.
      thresholds: [{ type: "percent", value: 0 }, ...steps.map((value) => ({ type, value }))],
      iconOnly: iconSet.iconOnly ?? false,
      reverse: iconSet.reverse ?? false,
    });
  }

  return formats;
}

const X14_NAMESPACE = "http://schemas.microsoft.com/office/spreadsheetml/2009/9/main";
const XM_NAMESPACE = "http://schemas.microsoft.com/office/excel/2006/main";
/** Links a 2007 data bar rule to its 2010 definition in the worksheet's `extLst`. */
const DATA_BAR_ID_EXTENSION_URI = "{B025F937-C7B1-47D3-B67F-A62EFF666E3E}";
/** The worksheet extension holding 2010 conditional formats. */
export const CONDITIONAL_FORMATTING_EXTENSION_URI = "{78C0D931-6437-407d-A8EE-F0AAD7539E65}";

/**
 * Deterministic GUID of the `index`th data bar of a sheet. The sheet name's hash keeps ids distinct
 * across sheets, so two builds of a workbook are byte-identical.
 */
export function dataBarId(sheetName: string, index: number, prefix = "DA7ABA51") {
  let hash = 0x811c9dc5;
  for (let position = 0; position < sheetName.length; position += 1) {
    hash ^= sheetName.charCodeAt(position);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  const sheet = hash.toString(16).toUpperCase().padStart(8, "0");
  const counter = (index + 1).toString(16).toUpperCase().padStart(12, "0");
  return `{${prefix}-${sheet.slice(0, 4)}-4${sheet.slice(4, 7)}-8${sheet.slice(7)}00-${counter}}`;
}

function cfvo(type: string, value?: number) {
  return value === undefined ? `<cfvo type="${type}"/>` : `<cfvo type="${type}" val="${value}"/>`;
}

/** The `cfRule` of a data bar or color scale; a data bar also needs `writeDataBarExtension`. */
export function writeVisualFormatRule(
  format: ResolvedVisualFormat,
  priority: number,
  dataBarGuid: string | undefined,
) {
  if (format.kind === "iconSet") {
    // Sets that only exist in Excel 2010 are written in the extension alone.
    if (format.x14) return "";
    return `<cfRule type="iconSet" priority="${priority}"><iconSet iconSet="${format.iconSet}"${format.iconOnly ? ' showValue="0"' : ""}${format.reverse ? ' reverse="1"' : ""}>${format.thresholds
      .map((threshold) => cfvo(threshold.type, threshold.value))
      .join("")}</iconSet></cfRule>`;
  }

  if (format.kind === "colorScale") {
    return `<cfRule type="colorScale" priority="${priority}"><colorScale>${format.stops
      .map((stop) => cfvo(stop.type, stop.value))
      .join("")}${format.stops
      .map((stop) => `<color rgb="${stop.color}"/>`)
      .join("")}</colorScale></cfRule>`;
  }

  const min = format.min === undefined ? cfvo("min") : cfvo("num", format.min);
  const max = format.max === undefined ? cfvo("max") : cfvo("num", format.max);
  return `<cfRule type="dataBar" priority="${priority}"><dataBar${format.barOnly ? ' showValue="0"' : ""}>${min}${max}<color rgb="${format.color}"/></dataBar><extLst><ext uri="${DATA_BAR_ID_EXTENSION_URI}" xmlns:x14="${X14_NAMESPACE}"><x14:id>${dataBarGuid}</x14:id></ext></extLst></cfRule>`;
}

function x14Cfvo(automatic: "autoMin" | "autoMax", value: number | undefined) {
  return value === undefined
    ? `<x14:cfvo type="${automatic}"/>`
    : `<x14:cfvo type="num"><xm:f>${value}</xm:f></x14:cfvo>`;
}

/**
 * The worksheet `ext` with the Excel 2010 form of every data bar (solid fill, negative bars in their
 * own color, an axis) and the icon sets only Excel 2010 has. Excel 2007 and readers that skip
 * extensions draw the 2007 data bar rule instead, and no icons for those sets.
 */
export function writeDataBarExtension(
  dataBars: Array<{
    guid: string;
    sqref: string;
    format: Extract<ResolvedVisualFormat, { kind: "dataBar" }>;
  }>,
  iconSets: Array<{
    guid: string;
    sqref: string;
    priority: number;
    format: Extract<ResolvedVisualFormat, { kind: "iconSet" }>;
  }> = [],
) {
  if (dataBars.length === 0 && iconSets.length === 0) return "";

  return `<ext uri="${CONDITIONAL_FORMATTING_EXTENSION_URI}" xmlns:x14="${X14_NAMESPACE}"><x14:conditionalFormattings>${dataBars
    .map(
      ({ guid, sqref, format }) =>
        `<x14:conditionalFormatting xmlns:xm="${XM_NAMESPACE}"><x14:cfRule type="dataBar" id="${guid}"><x14:dataBar minLength="0" maxLength="100" border="1"${format.gradient ? "" : ' gradient="0"'} negativeBarBorderColorSameAsPositive="0">${x14Cfvo("autoMin", format.min)}${x14Cfvo("autoMax", format.max)}<x14:borderColor rgb="${format.color}"/><x14:negativeFillColor rgb="${format.negativeColor}"/><x14:negativeBorderColor rgb="${format.negativeColor}"/><x14:axisColor rgb="${format.axisColor}"/></x14:dataBar></x14:cfRule><xm:sqref>${sqref}</xm:sqref></x14:conditionalFormatting>`,
    )
    .join("")}${iconSets
    .map(
      ({ guid, sqref, priority, format }) =>
        `<x14:conditionalFormatting xmlns:xm="${XM_NAMESPACE}"><x14:cfRule type="iconSet" priority="${priority}" id="${guid}"><x14:iconSet iconSet="${format.iconSet}"${format.iconOnly ? ' showValue="0"' : ""}${format.reverse ? ' reverse="1"' : ""}>${format.thresholds
          .map(
            (threshold) =>
              `<x14:cfvo type="${threshold.type}"><xm:f>${threshold.value}</xm:f></x14:cfvo>`,
          )
          .join(
            "",
          )}</x14:iconSet></x14:cfRule><xm:sqref>${sqref}</xm:sqref></x14:conditionalFormatting>`,
    )
    .join("")}</x14:conditionalFormattings></ext>`;
}
