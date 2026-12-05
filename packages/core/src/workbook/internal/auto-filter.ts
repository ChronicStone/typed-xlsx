import type { PlannedMergeRange } from "../../planner/rows";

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
