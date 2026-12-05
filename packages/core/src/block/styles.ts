import { deepMerge } from "../styles/merge";
import { spreadsheetThemes, type SpreadsheetTheme } from "../styles/theme";
import type { CellStyle } from "../styles/types";
import type { BlockPart, BlockPartStyles } from "./grid";
import type { BlockPlan } from "./plan";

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
  theme: SpreadsheetTheme = spreadsheetThemes.classic,
  rightToLeft = false,
): BlockPartStyles {
  const start: CellStyle = {
    alignment: { horizontal: rightToLeft ? "right" : "left", indent: 1 },
  };
  return Object.fromEntries(
    (Object.keys(PART_SLOTS) as BlockPart[]).map((part) => [
      part,
      deepMerge<CellStyle>(
        part === "title" || part === "subtitle" ? { alignment: start.alignment } : start,
        theme.slot(PART_SLOTS[part]),
        block.style?.[part],
      ),
    ]),
  ) as BlockPartStyles;
}
