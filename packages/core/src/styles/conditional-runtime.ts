import { normalizeConditionalStyleInput } from "./conditional-types";
import { toCellRef } from "../ooxml/cells";
import { relativeColumnRef } from "../ooxml/relative-refs";
import type { ConditionalCellStyle, ConditionalStyleRule } from "./conditional-types";
import type { FormulaExpr } from "../formula/expr";
import type { ResolvedColumn } from "../planner/rows";
import {
  resolveVisualFormats,
  type ResolvedVisualFormat,
  type VisualFormatDefaults,
} from "./visual-formats";

export interface SerializedConditionalStyleRule {
  formula: string;
  priority: number;
  style: ConditionalCellStyle;
}

export interface WorksheetConditionalFormattingBlock {
  ref: string;
  rules: SerializedConditionalStyleRule[];
  /** The column's color scale and data bar, written after `rules`. They hold no formula. */
  visuals?: ResolvedVisualFormat[];
}

export function buildWorksheetConditionalFormatting<T extends object>(params: {
  columns: ResolvedColumn<T>[];
  rowStart: number;
  rowEnd: number;
  /**
   * Row ranges to cover instead of `rowStart` to `rowEnd`: the record rows of a grouped table,
   * between its label and subtotal rows.
   */
  rowRanges?: ReadonlyArray<readonly [number, number]>;
  columnOffset: number;
  mode: "report" | "excel-table";
  /** Theme colors for data bars and color scales that set none. */
  visualDefaults?: VisualFormatDefaults;
  /** The schema's `.rows({ conditionalStyle })`: one block over every column. */
  rowRules?: ConditionalStyleRule<string, string>[];
}) {
  if (params.rowEnd < params.rowStart || params.rowRanges?.length === 0) {
    return [] as WorksheetConditionalFormattingBlock[];
  }

  const columnBlocks = params.columns.flatMap((column, columnIndex) => {
    const rules = normalizeConditionalStyleInput(column.conditionalStyle) ?? [];
    const visuals = resolveVisualFormats(column, params.visualDefaults);
    if (rules.length === 0 && visuals.length === 0) {
      return [];
    }

    const absoluteColumnIndex = params.columnOffset + columnIndex;
    const ref = (params.rowRanges ?? [[params.rowStart, params.rowEnd] as const])
      .map(
        ([start, end]) =>
          `${toCellRef(start, absoluteColumnIndex)}:${toCellRef(end, absoluteColumnIndex)}`,
      )
      .join(" ");

    return [
      {
        ref,
        rules: rules.map((rule, ruleIndex) => ({
          formula: serializeConditionalFormulaExpr(
            rule.condition,
            params.columns,
            columnIndex,
            params.mode,
            params.columnOffset,
          ),
          priority: ruleIndex + 1,
          style: rule.style,
        })),
        ...(visuals.length > 0 ? { visuals } : {}),
      },
    ];
  });

  if (!params.rowRules?.length || params.columns.length === 0) return columnBlocks;

  // Written after the column blocks, so a column's own rules take priority over the row's.
  // Each reference is fixed on its column and relative on the row ($B2), in both modes: the
  // range starts on the first column, so a relative column would shift across it.
  const lastColumnIndex = params.columnOffset + params.columns.length - 1;
  return [
    ...columnBlocks,
    {
      // A grouped table's label and subtotal rows are not records: the rule covers record rows only.
      ref: (params.rowRanges ?? [[params.rowStart, params.rowEnd] as const])
        .map(
          ([start, end]) =>
            `${toCellRef(start, params.columnOffset)}:${toCellRef(end, lastColumnIndex)}`,
        )
        .join(" "),
      rules: params.rowRules.map((rule, ruleIndex) => ({
        formula: serializeConditionalFormulaExpr(
          rule.condition,
          params.columns,
          ROW_RULE_TARGET,
          "report",
          params.columnOffset,
        ),
        priority: ruleIndex + 1,
        style: rule.style,
      })),
    },
  ];
}

/** Target column of a row rule: no column, so every reference is fixed on its column. */
const ROW_RULE_TARGET = -1;

function serializeConditionalFormulaExpr<T extends object>(
  expr: FormulaExpr<string, string>,
  columns: ResolvedColumn<T>[],
  targetColumnIndex: number,
  mode: "report" | "excel-table",
  columnOffset: number,
): string {
  if (expr.kind === "literal") {
    if (typeof expr.value === "string") {
      return `"${expr.value.replaceAll('"', '""')}"`;
    }

    if (typeof expr.value === "boolean") {
      return expr.value ? "TRUE" : "FALSE";
    }

    return String(expr.value);
  }

  if (expr.kind === "ref") {
    const columnIndex = columns.findIndex((column) => column.id === expr.columnId);
    if (columnIndex < 0) {
      throw new Error(`Unknown formula column reference '${expr.columnId}'.`);
    }

    if (mode === "excel-table") {
      const headerLabel = columns[columnIndex]?.headerLabel;
      if (!headerLabel) {
        throw new Error(`Unknown formula column reference '${expr.columnId}'.`);
      }

      return `INDIRECT("RC[${columnIndex - targetColumnIndex}]",FALSE)`;
    }

    return relativeColumnRef(
      columnOffset + columnIndex,
      columnIndex === targetColumnIndex || targetColumnIndex === ROW_RULE_TARGET,
    );
  }

  if (expr.kind === "scope-aggregate") {
    const scopeColumns = columns.filter((column) => column.scopeIds.includes(expr.scopeId));
    if (scopeColumns.length === 0) {
      throw new Error(`Unknown or empty formula scope reference '${expr.scopeId}'.`);
    }

    const refs = scopeColumns.map((column) => {
      const columnIndex = columns.findIndex((candidate) => candidate.id === column.id);
      if (columnIndex < 0) {
        throw new Error(`Unknown formula column reference '${column.id}'.`);
      }

      if (mode === "excel-table") {
        return `INDIRECT("RC[${columnIndex - targetColumnIndex}]",FALSE)`;
      }

      return relativeColumnRef(
        columnOffset + columnIndex,
        columnIndex === targetColumnIndex || targetColumnIndex === ROW_RULE_TARGET,
      );
    });

    return `${expr.aggregate}(${refs.join(",")})`;
  }

  if (expr.kind === "series" || expr.kind === "collection-aggregate") {
    throw new Error(`Unsupported conditional formula expression kind '${expr.kind}'.`);
  }

  if (expr.kind === "table-range" || expr.kind === "summary-ref") {
    throw new Error(
      "Conditional styles can't read other tables or summary cells. Compute the value in a formula column and style on it.",
    );
  }

  if (expr.kind === "function") {
    return `${expr.name}(${expr.args
      .map((arg) =>
        serializeConditionalFormulaExpr(arg, columns, targetColumnIndex, mode, columnOffset),
      )
      .join(",")})`;
  }

  const left = serializeConditionalFormulaExpr(
    expr.left,
    columns,
    targetColumnIndex,
    mode,
    columnOffset,
  );
  const right = serializeConditionalFormulaExpr(
    expr.right,
    columns,
    targetColumnIndex,
    mode,
    columnOffset,
  );
  return `(${left}${expr.op}${right})`;
}
