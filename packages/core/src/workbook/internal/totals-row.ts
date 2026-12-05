import { getCellPrimitiveValue, isFormulaCell, type CellData } from "../../cell-data";
import { toExcelSerial } from "../../excel-date";
import type { ExcelTableTotalsRowFunction, PrimitiveCellValue } from "../../schema/builder";
import { staticColumnNumFmt } from "../../planner/metrics";
import type { CellStyle } from "../../styles/types";

export type ExcelTotalsRowStats = {
  /** A formula cell had no known value or an error: the totals value is left to Excel. */
  unknown?: true;
  nonEmptyCount: number;
  numericCount: number;
  sum: number;
  min?: number;
  max?: number;
} & (
  | { functionName: "stdDev" | "var"; values: number[] }
  | { functionName: Exclude<ExcelTableTotalsRowFunction, "stdDev" | "var">; values?: never }
);

export function createExcelTotalsRowStats(
  functionName: ExcelTableTotalsRowFunction,
): ExcelTotalsRowStats {
  const stats = {
    nonEmptyCount: 0,
    numericCount: 0,
    sum: 0,
  };
  return functionName === "stdDev" || functionName === "var"
    ? { ...stats, functionName, values: [] }
    : { ...stats, functionName };
}

/** Steps a body cell. A formula cell counts by its stored value; without one, the total is unknown. */
export function stepExcelTotalsRowCell(stats: ExcelTotalsRowStats, cell: CellData) {
  if (isFormulaCell(cell)) {
    if (cell.error || cell.value === undefined || cell.value === null) {
      stats.unknown = true;
      return;
    }
    // A formula is never empty to SUBTOTAL(103, …), even when it shows "".
    if (cell.value === "") stats.nonEmptyCount += 1;
    else stepExcelTotalsRowStats(stats, cell.value);
    return;
  }
  stepExcelTotalsRowStats(stats, getCellPrimitiveValue(cell));
}

export function stepExcelTotalsRowStats(stats: ExcelTotalsRowStats, value: PrimitiveCellValue) {
  if (value !== null && value !== undefined && value !== "") {
    stats.nonEmptyCount += 1;
  }

  const number = toNumericCellValue(value);
  if (number === undefined) {
    return;
  }

  stats.values?.push(number);
  stats.numericCount += 1;
  stats.sum += number;
  stats.min = stats.min === undefined ? number : Math.min(stats.min, number);
  stats.max = stats.max === undefined ? number : Math.max(stats.max, number);
}

export function summarizeExcelTotalsRowValues(
  cells: CellData[],
  functionName: ExcelTableTotalsRowFunction,
): PrimitiveCellValue {
  const stats = createExcelTotalsRowStats(functionName);
  cells.forEach((cell) => stepExcelTotalsRowCell(stats, cell));
  return finalizeExcelTotalsRowStats(stats);
}

export function finalizeExcelTotalsRowStats(stats: ExcelTotalsRowStats): PrimitiveCellValue {
  if (stats.unknown) return undefined;
  switch (stats.functionName) {
    case "count":
      return stats.nonEmptyCount;
    case "countNums":
      return stats.numericCount;
    case "sum":
      return stats.sum;
    case "average":
      return stats.numericCount > 0 ? stats.sum / stats.numericCount : undefined;
    case "min":
      return stats.min;
    case "max":
      return stats.max;
    case "stdDev":
    case "var": {
      if (stats.numericCount < 2) return undefined;
      const mean = stats.sum / stats.numericCount;
      const squaredDiffs = stats.values.reduce((sum, value) => sum + (value - mean) ** 2, 0);
      const sampleVariance = squaredDiffs / (stats.numericCount - 1);
      return stats.functionName === "stdDev" ? Math.sqrt(sampleVariance) : sampleVariance;
    }
  }
}

function toNumericCellValue(value: PrimitiveCellValue) {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : undefined;
  }

  if (value instanceof Date) {
    return toExcelSerial(value);
  }

  return undefined;
}

/**
 * The style of a column's totals cell: the column's static style, with the column's number format
 * (`format` or `style.numFmt`) for a total in the column's unit. A count is a number of cells, so
 * it gets no number format.
 */
export function excelTotalsRowCellStyle(
  column: { format?: unknown; style?: unknown },
  totalsRow: { function: ExcelTableTotalsRowFunction } | { label: unknown } | undefined,
): CellStyle | undefined {
  const style =
    typeof column.style === "object" && column.style !== null
      ? (column.style as CellStyle)
      : undefined;
  if (!totalsRow || !("function" in totalsRow)) return style;
  if (totalsRow.function === "count" || totalsRow.function === "countNums") {
    if (style?.numFmt === undefined) return style;
    const { numFmt: _numFmt, ...rest } = style;
    return rest;
  }
  const numFmt = staticColumnNumFmt(column);
  return typeof numFmt === "string" ? { ...style, numFmt } : style;
}
