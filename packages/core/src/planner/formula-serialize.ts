import { formulaTextValue } from "../workbook/internal/limits";
import type { FormulaExpr, FormulaScopeAggregateName } from "../formula/expr";
import { serializeEmptyScopeAggregate } from "../formula/empty-scope";
import {
  escapeStructuredReferenceHeader,
  serializeExcelTableCurrentRowRef,
} from "../formula/structured-reference";
import { toCellRef } from "../ooxml/cells";
import type { ResolvedColumn } from "./rows";
import type { FormulaTableResolver } from "../workbook/internal/cross-table";
import { CrossTableError } from "../workbook/internal/cross-table";

export function resolveFormulaScopeColumns<T extends object>(
  columns: ResolvedColumn<T>[],
  scopeId: string,
) {
  return columns.filter((column) => column.scopeIds.includes(scopeId));
}

export function serializeFormulaScopeExpr<T extends object>(params: {
  aggregate: FormulaScopeAggregateName;
  columns: ResolvedColumn<T>[];
  scopeId: string;
  mode: "report" | "excel-table";
  tableName?: string;
  rowIndex: number;
  referenceRowsByColumnId?: Map<string, number>;
  rowSeriesBoundsByColumnId?: Map<string, { startRow: number; endRow: number }>;
}) {
  const scopeColumns = resolveFormulaScopeColumns(params.columns, params.scopeId);
  if (scopeColumns.length === 0) {
    return serializeEmptyScopeAggregate(params.aggregate, params.scopeId);
  }

  if (params.mode === "excel-table") {
    const refs = scopeColumns.map((column) =>
      params.tableName
        ? serializeExcelTableCurrentRowRef(params.tableName, column.headerLabel)
        : `[@[${escapeStructuredReferenceHeader(column.headerLabel)}]]`,
    );
    return `${params.aggregate}(${refs.join(",")})`;
  }

  const cellRefs = scopeColumns.map((column) => {
    const columnIndex = params.columns.findIndex((candidate) => candidate.id === column.id);
    if (columnIndex < 0) {
      throw new Error(`Unknown formula column reference '${column.id}'.`);
    }
    const resolvedRowIndex = params.referenceRowsByColumnId?.get(column.id) ?? params.rowIndex;
    return toCellRef(resolvedRowIndex + 1, columnIndex);
  });

  return `${params.aggregate}(${cellRefs.join(",")})`;
}

export function serializeFormulaExpr<T extends object>(
  expr: FormulaExpr<string, string>,
  columns: ResolvedColumn<T>[],
  rowIndex: number,
  mode: "report" | "excel-table",
  tableName?: string,
  referenceRowsByColumnId?: Map<string, number>,
  rowSeriesBoundsByColumnId?: Map<string, { startRow: number; endRow: number }>,
  tables?: FormulaTableResolver,
): string {
  if (expr.kind === "literal") {
    if (typeof expr.value === "string") {
      return formulaTextValue(expr.value);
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

      return tableName
        ? serializeExcelTableCurrentRowRef(tableName, headerLabel)
        : `[@[${escapeStructuredReferenceHeader(headerLabel)}]]`;
    }

    const resolvedRowIndex = referenceRowsByColumnId?.get(expr.columnId) ?? rowIndex;
    return toCellRef(resolvedRowIndex + 1, columnIndex);
  }

  if (expr.kind === "series") {
    return serializeSeriesRange(expr.columnId, columns, mode, rowSeriesBoundsByColumnId);
  }

  if (expr.kind === "collection-aggregate") {
    return `${expr.aggregate}(${serializeSeriesRange(expr.target.columnId, columns, mode, rowSeriesBoundsByColumnId)})`;
  }

  if (expr.kind === "scope-aggregate") {
    return serializeFormulaScopeExpr({
      aggregate: expr.aggregate,
      columns,
      scopeId: expr.scopeId,
      mode,
      tableName,
      rowIndex,
      referenceRowsByColumnId,
      rowSeriesBoundsByColumnId,
    });
  }

  if (expr.kind === "table-range") {
    return requireTables(tables).range(expr);
  }

  if (expr.kind === "summary-ref") {
    throw new Error(
      `refs.summary("${expr.columnId}") reads a summary cell, so it only works in summary formulas.`,
    );
  }

  if (expr.kind === "function") {
    const empty = tables?.emptyCall(expr.name, expr.args);
    if (empty !== undefined) return empty;
    return `${expr.name}(${expr.args
      .map((arg) =>
        serializeFormulaExpr(
          arg,
          columns,
          rowIndex,
          mode,
          tableName,
          referenceRowsByColumnId,
          rowSeriesBoundsByColumnId,
          tables,
        ),
      )
      .join(",")})`;
  }

  return `(${serializeFormulaExpr(expr.left, columns, rowIndex, mode, tableName, referenceRowsByColumnId, rowSeriesBoundsByColumnId, tables)}${expr.op}${serializeFormulaExpr(expr.right, columns, rowIndex, mode, tableName, referenceRowsByColumnId, rowSeriesBoundsByColumnId, tables)})`;
}

/** The resolver of a table whose formulas read other tables; it has none when nothing is bound. */
export function requireTables(tables: FormulaTableResolver | undefined) {
  if (!tables) {
    throw new CrossTableError(
      "it reads another table (tables.<name>), but the table has no tables bound. Declare the tables with .uses() on the schema and bind them with the tables option of .table().",
    );
  }
  return tables;
}

/** `row.series(columnId)` as an A1 range over the current logical row's physical rows. */
function serializeSeriesRange<T extends object>(
  columnId: string,
  columns: ResolvedColumn<T>[],
  mode: "report" | "excel-table",
  rowSeriesBoundsByColumnId?: Map<string, { startRow: number; endRow: number }>,
) {
  const columnIndex = columns.findIndex((column) => column.id === columnId);
  if (columnIndex < 0) {
    throw new Error(`Unknown formula column reference '${columnId}'.`);
  }

  if (mode === "excel-table") {
    throw new Error("Series aggregates are not supported in native Excel table formulas.");
  }

  const bounds = rowSeriesBoundsByColumnId?.get(columnId);
  if (!bounds) {
    throw new Error(`Missing series bounds for formula column reference '${columnId}'.`);
  }

  return `${toCellRef(bounds.startRow + 1, columnIndex)}:${toCellRef(bounds.endRow + 1, columnIndex)}`;
}
