import { measurePrimitiveValue, resolveColumnWidth } from "../../planner/metrics";
import type { PlannedMergeRange, ResolvedColumn } from "../../planner/rows";

/**
 * Characters Excel's filter button covers at the right of a header cell: about 17 pixels, or 2.4
 * characters of the default font, rounded up.
 */
export const FILTER_BUTTON_WIDTH = 3;

/**
 * Makes room for the filter button in each header of a filtered table, so the button does not
 * cover the end of the header text. Columns with a fixed `width`, or `autoWidth: false`, keep it.
 */
export function widenColumnsForFilterButtons(
  columnWidths: Map<string, number>,
  columns: readonly ResolvedColumn<any>[],
) {
  for (const column of columns) {
    columnWidths.set(
      column.id,
      resolveColumnWidth({
        column,
        currentWidth: columnWidths.get(column.id) ?? 0,
        measuredWidth: measurePrimitiveValue(column.headerLabel) + FILTER_BUTTON_WIDTH,
      }),
    );
  }
}

function isAutoFilterRequested(autoFilter: boolean | undefined, tableId: string) {
  if (autoFilter !== undefined && typeof autoFilter !== "boolean") {
    // `{ enabled }` was a report-only form before 6.0.
    throw new Error(`Table '${tableId}': autoFilter is true or false.`);
  }
  return autoFilter ?? false;
}

export function resolveAutoFilter(params: {
  autoFilter: boolean | undefined;
  merges: PlannedMergeRange[];
  tableId: string;
  mode: "buffered" | "stream";
  warn?: boolean;
}) {
  if (!isAutoFilterRequested(params.autoFilter, params.tableId)) {
    return false;
  }

  if (params.merges.length === 0) {
    return true;
  }

  if (params.warn !== false) {
    console.warn(
      `[typed-xlsx] Disabled autoFilter for ${params.mode} table '${params.tableId}' because the rendered report contains vertically merged body cells from sub-row expansion. Worksheet auto-filters operate on flat physical rows; use a flat report table or native Excel tables for filtered views.`,
    );
  }

  return false;
}
