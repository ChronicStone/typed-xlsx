import { toExcelSerial } from "../excel-date";
import { toWallClockValue } from "../time-zone";
import type { FormulaExpr } from "../formula/expr";
import type { ResolvedColumn } from "../planner/rows";
import { toCellRef } from "../ooxml/cells";
import { relativeColumnRef } from "../ooxml/relative-refs";
import {
  assertValidationMessageFits,
  EXCEL_MAX_VALIDATION_FORMULA,
  fitsInlineList,
} from "../workbook/internal/limits";
import type { ResolvedValidationMessage } from "../text";
import type { ResolvedValidationRule, ValidationOperator, ValidationType } from "./types";
import type { FormulaTableResolver } from "../workbook/internal/cross-table";
import { requireTables } from "../planner/formula-serialize";

export interface WorksheetDataValidation {
  ref: string;
  type: ValidationType;
  operator?: ValidationOperator;
  formula1?: string;
  formula2?: string;
  allowBlank?: boolean;
  showDropDown?: boolean;
  prompt?: ResolvedValidationMessage;
  error?: ResolvedValidationMessage;
  errorStyle?: "warning" | "information";
  /** List values written to the workbook's lookup sheet; `formula1` is set when it is written. */
  lookupList?: ReadonlyArray<string | number>;
}

export function buildWorksheetDataValidations<T extends object>(params: {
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
  /** The tables the schema reads (`.uses()`), for lists and rules over them. */
  tables?: FormulaTableResolver;
}) {
  if (params.rowEnd < params.rowStart || params.rowRanges?.length === 0) {
    return [] as WorksheetDataValidation[];
  }

  return params.columns.flatMap((column, columnIndex) => {
    const validation = column.validation as ResolvedValidationRule<string, string> | undefined;
    if (!validation) {
      return [];
    }

    const lookupList =
      validation.type === "list" &&
      Array.isArray(validation.source) &&
      !fitsInlineList(validation.source)
        ? validation.source
        : undefined;
    assertValidationMessageFits(column.id, "Prompt", validation.prompt);
    assertValidationMessageFits(column.id, "Error", validation.error);

    const absoluteColumnIndex = params.columnOffset + columnIndex;
    const formulas = {
      formula1: lookupList
        ? undefined
        : serializeValidationFormula(
            validation.type === "list"
              ? (validation.source ?? validation.formula1)
              : validation.formula1,
            params.columns,
            columnIndex,
            params.mode,
            params.columnOffset,
            validation.type,
            params.tables,
            column.id,
          ),
      formula2: serializeValidationFormula(
        validation.formula2,
        params.columns,
        columnIndex,
        params.mode,
        params.columnOffset,
        validation.type,
        params.tables,
        column.id,
      ),
    };
    for (const formula of [formulas.formula1, formulas.formula2]) {
      if (formula !== undefined && formula.length > EXCEL_MAX_VALIDATION_FORMULA) {
        throw new Error(
          `Column '${column.id}' has a validation formula of ${formula.length} characters; Excel allows ${EXCEL_MAX_VALIDATION_FORMULA}. Shorten its text values.`,
        );
      }
    }
    const ref = (params.rowRanges ?? [[params.rowStart, params.rowEnd] as const])
      .map(
        ([start, end]) =>
          `${toCellRef(start, absoluteColumnIndex)}:${toCellRef(end, absoluteColumnIndex)}`,
      )
      .join(" ");

    return [
      {
        ref,
        type: validation.type,
        operator: validation.operator,
        formula1: formulas.formula1,
        ...(lookupList ? { lookupList } : {}),
        formula2: formulas.formula2,
        allowBlank: validation.allowBlank,
        showDropDown: validation.showDropDown,
        prompt: validation.prompt,
        error: validation.error,
        ...(validation.errorStyle && validation.errorStyle !== "stop"
          ? { errorStyle: validation.errorStyle }
          : {}),
      },
    ];
  });
}

// `Array.isArray` does not narrow a `ReadonlyArray` out of a union.
function isList(value: unknown): value is ReadonlyArray<string | number> {
  return Array.isArray(value);
}

function serializeValidationFormula<T extends object>(
  value:
    | string
    | number
    | Date
    | ReadonlyArray<string | number>
    | FormulaExpr<string, string>
    | undefined,
  columns: ResolvedColumn<T>[],
  targetColumnIndex: number,
  mode: "report" | "excel-table",
  columnOffset: number,
  validationType?: ValidationType,
  tables?: FormulaTableResolver,
  columnId?: string,
) {
  if (value === undefined) {
    return undefined;
  }

  try {
    return serializeValidationValue(
      value,
      columns,
      targetColumnIndex,
      mode,
      columnOffset,
      validationType,
      tables,
    );
  } catch (error) {
    if (error instanceof Error && error.name === "CrossTableError") {
      throw new Error(`Validation of column '${columnId}': ${error.message}`, { cause: error });
    }
    throw error;
  }
}

function serializeValidationValue<T extends object>(
  value: string | number | Date | ReadonlyArray<string | number> | FormulaExpr<string, string>,
  columns: ResolvedColumn<T>[],
  targetColumnIndex: number,
  mode: "report" | "excel-table",
  columnOffset: number,
  validationType: ValidationType | undefined,
  tables: FormulaTableResolver | undefined,
) {
  if (isList(value)) {
    if (validationType !== "list") {
      return undefined;
    }

    return `"${value.map((entry) => String(entry).replaceAll('"', '""')).join(",")}"`;
  }

  if (value instanceof Date) {
    return String(toExcelSerial(toWallClockValue(value, columns[targetColumnIndex]?.wallClock)));
  }

  if (typeof value === "string") {
    return validationType === "custom" ? value : `"${value.replaceAll('"', '""')}"`;
  }

  if (typeof value === "number") {
    return String(value);
  }

  return serializeValidationExpr(value, columns, targetColumnIndex, mode, columnOffset, tables);
}

function serializeValidationExpr<T extends object>(
  expr: FormulaExpr<string, string>,
  columns: ResolvedColumn<T>[],
  targetColumnIndex: number,
  mode: "report" | "excel-table",
  columnOffset: number,
  tables?: FormulaTableResolver,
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
      throw new Error(`Unknown validation column reference '${expr.columnId}'.`);
    }

    if (mode === "excel-table") {
      return `INDIRECT("RC[${columnIndex - targetColumnIndex}]",FALSE)`;
    }

    return relativeColumnRef(columnOffset + columnIndex, columnIndex === targetColumnIndex);
  }

  if (expr.kind === "scope-aggregate") {
    throw new Error("Scope references are not supported in data validation rules.");
  }

  if (expr.kind === "series" || expr.kind === "collection-aggregate") {
    throw new Error(`Unsupported validation expression kind '${expr.kind}'.`);
  }

  if (expr.kind === "table-range") {
    // An empty report table has no range: the list offers nothing.
    if (requireTables(tables).emptyCall("LIST", [expr]) !== undefined) return '" "';
    // Data validation takes no structured reference: an Excel table is read as an A1 range too.
    return requireTables(tables).range(expr, true);
  }

  if (expr.kind === "function") {
    const empty = tables?.emptyCall(expr.name, expr.args);
    if (empty !== undefined) return empty;
    return `${expr.name}(${expr.args.map((arg) => serializeValidationExpr(arg, columns, targetColumnIndex, mode, columnOffset, tables)).join(",")})`;
  }

  if (expr.kind !== "binary") {
    throw new Error("Unsupported validation expression kind.");
  }

  const left = serializeValidationExpr(
    expr.left,
    columns,
    targetColumnIndex,
    mode,
    columnOffset,
    tables,
  );
  const right = serializeValidationExpr(
    expr.right,
    columns,
    targetColumnIndex,
    mode,
    columnOffset,
    tables,
  );
  return `(${left}${expr.op}${right})`;
}
