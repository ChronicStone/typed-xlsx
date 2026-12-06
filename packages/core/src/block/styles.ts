import { deepMerge } from "../styles/merge";
import {
  createBlockSlots,
  DEFAULT_THEME_TOKENS,
  type SpreadsheetBlockSlotName,
  type SpreadsheetTheme,
} from "../styles/theme";
import type { CellStyle } from "../styles/types";
import type { BlockPart, BlockPartStyles } from "./grid";
import type { BlockPlan } from "./plan";

let defaultSlots: Record<SpreadsheetBlockSlotName, CellStyle> | undefined;

const PART_SLOTS = {
  title: "blockTitle",
  subtitle: "blockSubtitle",
  fieldLabel: "blockFieldLabel",
  fieldValue: "blockFieldValue",
  kpiLabel: "blockKpiLabel",
  kpiValue: "blockKpiValue",
} as const satisfies Record<BlockPart, string>;

/**
 * Styles of a block's parts: the theme's block slots, then the block's own `style`. Text starts on
 * the reading side: `left` and `right` are physical edges, so a right-to-left sheet gets `right`.
 */
export function resolveBlockPartStyles(
  block: Pick<BlockPlan, "style">,
  theme?: SpreadsheetTheme,
  rightToLeft = false,
): BlockPartStyles {
  // Without a theme, the default theme's block slots, built from its tokens alone: building the
  // whole default theme would put the theme engine in bundles that never use a theme.
  const slot = (name: SpreadsheetBlockSlotName) =>
    theme ? theme.slot(name) : (defaultSlots ??= createBlockSlots(DEFAULT_THEME_TOKENS))[name];
  const start: CellStyle = {
    alignment: { horizontal: rightToLeft ? "right" : "left", indent: 1 },
  };
  return Object.fromEntries(
    (Object.keys(PART_SLOTS) as BlockPart[]).map((part) => [
      part,
      deepMerge<CellStyle>(
        part === "title" || part === "subtitle" ? { alignment: start.alignment } : start,
        slot(PART_SLOTS[part]),
        block.style?.[part],
      ),
    ]),
  ) as BlockPartStyles;
}
