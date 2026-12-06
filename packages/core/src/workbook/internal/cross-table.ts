import { FormulaError, type CellData } from "../../cell-data";
import type { FormulaExpr, FormulaTableRangeExpr } from "../../formula/expr";
import type { FormulaRangeStats } from "../../formula/evaluate";
import { escapeStructuredReferenceHeader } from "../../formula/structured-reference";
import { collectTableRanges } from "../../formula/tables";
import {
  CriteriaIndex,
  LookupIndex,
  StatsAccumulator,
  UNKNOWN_RESULT,
  type TableResult,
} from "../../formula/table-data";
import { toCellRef } from "../../ooxml/cells";
import { xmlEscape } from "../../ooxml/xml";
import { EXCEL_MAX_FORMULA_LENGTH, EXCEL_MAX_VALIDATION_FORMULA } from "./limits";
import { recordRowRanges } from "../../row-groups/plan";
import { tableBodyRowCount, type LayoutTableLike, type PositionedTable } from "./layout";
import { buildReportChrome } from "./report-chrome";
import { groupSummaryRows } from "./summaries";

/**
 * Cross-table formulas: a table reads another table of the workbook through the names its schema
 * declared with `.uses()`, bound with the `tables` option of `.table()`.
 *
 * A native Excel table is read with structured references (`Rates[[Rate]]`), which hold wherever
 * the table lands. A report table is read with an absolute range on its sheet; the formula is
 * planned before the sheets are laid out, so the range is written as a placeholder and filled in
 * when the sheet is written, with the final sheet name and row numbers.
 */

/** Thrown for a binding problem; the formula column's id is added by the caller. */
export class CrossTableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CrossTableError";
  }
}

export interface BoundTableColumn {
  id: string;
  headerLabel: string;
  /** Number of summary rows of a report column. */
  summaryCount: number;
  /** A native Excel table column with a totals row cell. */
  hasTotals: boolean;
}

/** Where a bound report table sits, known once its sheet is laid out. Rows and columns are 0-based. */
export interface BoundTableLocation {
  worksheetName: string;
  bodyRow: number;
  bodyRowCount: number;
  columnOffset: number;
  /** Worksheet row of each summary row (report) or of the totals row (Excel table, index 0). */
  summaryRows: number[];
  /**
   * Body rows (1-based) holding records, for a table that groups its rows: its label and subtotal
   * rows sit between them.
   */
  recordRanges?: ReadonlyArray<readonly [number, number]>;
}

/**
 * The data a stored value reads: queried once the bound table is complete. A streamed table only
 * keeps what was registered before its rows were committed.
 */
export interface BoundTableData {
  stats(columnIndex: number): FormulaRangeStats | undefined;
  lookup(whereIndex: number, takeIndex: number): LookupIndex | undefined;
  criteria(whereIndex: number, valueIndex: number): CriteriaIndex | undefined;
  summary(columnIndex: number, index: number): CellData | undefined;
}

/** A table that other tables read. One per table of the workbook, shared by every reader. */
export interface BoundTable {
  /** Number in the placeholders of report tables. */
  key: number;
  /** `"Sheet" / "table"`, for messages. */
  label: string;
  kind: "report" | "excel-table";
  excelTableName?: string;
  columns: readonly BoundTableColumn[];
  /** Data rows, before an empty Excel table's blank row. */
  rowCount(): number;
  data: BoundTableData;
  /** The table groups its rows (`groupBy`): label and subtotal rows sit among its records. */
  grouped?: boolean;
}

/** The tables a table reads, by the names of its schema's `.uses()`. */
export type TableBindings = ReadonlyMap<string, BoundTable>;

/**
 * Placeholder of a report table range: `[#XT<nonce>:<key>:<column>:<part>]`, with `d` for the
 * data rows and `s<n>` for summary row `n`. Brackets keep it out of the A1 reference shifter, and
 * the per-workbook nonce keeps any user text from ever matching it.
 */
export function createCrossTableNonce() {
  return Math.random().toString(36).slice(2, 8).toUpperCase();
}

function placeholder(nonce: string, key: number, column: number, part: string) {
  return `[#XT${nonce}:${key}:${column}:${part}]`;
}

function placeholderPattern(nonce: string) {
  return new RegExp(`\\[#XT${nonce}:(\\d+):(\\d+):(d|s\\d+|a[A-Z]+)\\]`, "g");
}

function quoteSheet(name: string) {
  return `'${name.replaceAll("'", "''")}'`;
}

function absolute(row: number, column: number) {
  const ref = toCellRef(row, column);
  const match = /^([A-Z]+)(\d+)$/.exec(ref)!;
  return `$${match[1]}$${match[2]}`;
}

/** The text of a placeholder, once the bound table is placed. */
export function resolveLocation(
  location: BoundTableLocation,
  column: number,
  part: string,
): string {
  const sheet = quoteSheet(location.worksheetName);
  const col = location.columnOffset + column;
  if (part.startsWith("a")) return groupedAggregate(location, col, part.slice(1));
  if (part === "d") {
    // An empty report table is written as constants before it gets here; an empty Excel table
    // keeps one blank data row.
    const rows = Math.max(location.bodyRowCount, 1);
    const from = absolute(location.bodyRow, col);
    const to = absolute(location.bodyRow + rows - 1, col);
    return from === to ? `${sheet}!${from}` : `${sheet}!${from}:${to}`;
  }
  const row = location.summaryRows[Number(part.slice(1))];
  if (row === undefined) {
    throw new Error("Internal error: a summary cell was read from a row the table does not have.");
  }
  return `${sheet}!${absolute(row, col)}`;
}

/** How the call that reads a grouped table is written in the schema, for its error. */
function groupedCallName(name: string) {
  const names: Record<string, string> = {
    LIST: "a validation list",
    INDEX: "lookup()",
    MATCH: "lookup()",
    COUNTIF: "countIf()",
    SUMIF: "sumIf()",
    AVERAGEIF: "averageIf()",
    COUNTBLANK: "countBlank()",
  };
  return names[name] ?? `${name.replace(/^_xlfn\./, "")}()`;
}

/** Functions that read a grouped table's record ranges, with the `AGGREGATE()` code of each. */
const GROUPED_AGGREGATES: Record<string, number | undefined> = {
  SUM: 9,
  AVERAGE: 1,
  MIN: 5,
  MAX: 4,
  COUNT: 2,
  COUNTA: undefined,
};
const EXCEL_MAX_FUNCTION_ARGUMENTS = 255;

/**
 * A whole call over a grouped table's column, `SUM('S'!$C$4:$C$6,'S'!$C$9:$C$12)`: its record
 * ranges only, so its label and subtotal rows are not counted. Past 255 ranges the calls nest. Past
 * Excel's 8,192 characters it is `AGGREGATE(code,0,body)`: option 0 skips the `SUBTOTAL()` cells of
 * the subtotal rows but, unlike `SUBTOTAL()`, still counts rows an autoFilter hides, so the result
 * does not change when the reader filters. `COUNTA` would count the group labels, so it throws.
 */
function groupedAggregate(location: BoundTableLocation, col: number, name: string) {
  const sheet = quoteSheet(location.worksheetName);
  const areas = (location.recordRanges ?? []).map(([start, end]) => {
    const from = absolute(location.bodyRow + start - 1, col);
    const to = absolute(location.bodyRow + end - 1, col);
    return from === to ? `${sheet}!${from}` : `${sheet}!${from}:${to}`;
  });
  if (areas.length === 0) return emptyRangeResult(name);
  // Past 255 arguments the calls nest: SUM, MIN and MAX of their own results; counts as the SUM
  // of the counts; AVERAGE as the nested SUM over the nested COUNT.
  const nest = (outer: string, inner: string, parts: string[]): string => {
    if (parts.length <= EXCEL_MAX_FUNCTION_ARGUMENTS) return `${inner}(${parts.join(",")})`;
    const groups: string[] = [];
    for (let start = 0; start < parts.length; start += EXCEL_MAX_FUNCTION_ARGUMENTS) {
      groups.push(
        `${inner}(${parts.slice(start, start + EXCEL_MAX_FUNCTION_ARGUMENTS).join(",")})`,
      );
    }
    return nest(outer, outer, groups);
  };
  const formula =
    name === "SUM" || name === "MIN" || name === "MAX"
      ? nest(name, name, areas)
      : name === "COUNT" || name === "COUNTA"
        ? nest("SUM", name, areas)
        : areas.length <= EXCEL_MAX_FUNCTION_ARGUMENTS
          ? `${name}(${areas.join(",")})`
          : `${nest("SUM", "SUM", areas)}/${nest("SUM", "COUNT", areas)}`;
  if (formula.length <= EXCEL_MAX_FORMULA_LENGTH) return formula;
  const code = GROUPED_AGGREGATES[name];
  if (code === undefined) {
    throw new CrossTableError(
      `it calls ${name}() over a column of a table that groups its rows into ${areas.length.toLocaleString("en-US")} record ranges, a formula longer than Excel's 8,192 characters. Use count() on a number column, which can skip the subtotal rows, or read a table without groupBy.`,
    );
  }
  const body = `${sheet}!${absolute(location.bodyRow, col)}:${absolute(location.bodyRow + location.bodyRowCount - 1, col)}`;
  return `_xlfn.AGGREGATE(${code},0,${body})`;
}

/**
 * Fills the placeholders of one formula and checks it against Excel's limit once complete: 8,192
 * characters, or 255 for a data validation formula.
 */
export function createCrossTableFormulaResolver(
  nonce: string,
  locate: (key: number) => BoundTableLocation,
) {
  const prefix = `[#XT${nonce}:`;
  return (formula: string, limit?: "validation") => {
    if (!formula.includes(prefix)) return formula;
    const resolved = resolveCrossTableText(formula, nonce, locate);
    const max = limit === "validation" ? EXCEL_MAX_VALIDATION_FORMULA : EXCEL_MAX_FORMULA_LENGTH;
    if (resolved.length > max) {
      throw new Error(
        `A formula that reads another table is ${resolved.length.toLocaleString("en-US")} characters once its ranges are written; Excel allows ${max.toLocaleString("en-US")}. Shorten the sheet name of the table it reads, or the formula.`,
      );
    }
    return resolved;
  };
}

/** Replaces placeholders in one formula's text. */
export function resolveCrossTableText(
  formula: string,
  nonce: string,
  locate: (key: number) => BoundTableLocation,
) {
  return formula.replace(placeholderPattern(nonce), (_match, key: string, column: string, part) =>
    resolveLocation(locate(Number(key)), Number(column), part),
  );
}

function unescapeXml(value: string) {
  return value
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");
}

const FORMULA_ELEMENTS = /<(f|calculatedColumnFormula|formula1|formula2)(\s[^>]*)?>([^<]*)<\/\1>/g;

/**
 * Replaces placeholders in worksheet or table XML: cell formulas, calculated column formulas and
 * data validation formulas. Each formula is checked against Excel's length limit once complete.
 */
export function resolveCrossTableXml(
  xml: string,
  nonce: string,
  locate: (key: number) => BoundTableLocation,
) {
  if (!xml.includes(`[#XT${nonce}:`)) return xml;
  return xml.replace(FORMULA_ELEMENTS, (match, tag: string, attributes = "", text: string) => {
    if (!text.includes(`[#XT${nonce}:`)) return match;
    const formula = resolveCrossTableText(unescapeXml(text), nonce, locate);
    const limit =
      tag === "formula1" || tag === "formula2"
        ? EXCEL_MAX_VALIDATION_FORMULA
        : EXCEL_MAX_FORMULA_LENGTH;
    if (formula.length > limit) {
      throw new Error(
        `A formula that reads another table is ${formula.length.toLocaleString("en-US")} characters once its ranges are written; Excel allows ${limit.toLocaleString("en-US")}. Shorten the sheet name of the table it reads, or the formula.`,
      );
    }
    return `<${tag}${attributes}>${xmlEscape(formula)}</${tag}>`;
  });
}

/** Excel function results when the range they read is an empty report table (no range exists). */
function emptyRangeResult(name: string) {
  switch (name) {
    case "SUM":
    case "COUNT":
    case "COUNTA":
    case "COUNTBLANK":
    case "COUNTIF":
    case "SUMIF":
    case "MIN":
    case "MAX":
      return "0";
    case "AVERAGE":
    case "AVERAGEIF":
      return "#DIV/0!";
    default:
      // INDEX/MATCH finds nothing; any other function has no range to read.
      return "#N/A";
  }
}

/** Serializes the parts of a formula that read other tables. */
export interface FormulaTableResolver {
  /**
   * Text of a table range. `a1` asks for an A1 range even for a native Excel table, as data
   * validation and conditional formats don't take structured references.
   */
  range(expr: FormulaTableRangeExpr, a1?: boolean): string;
  /** The constant a function writes when it reads an empty report table, else `undefined`. */
  emptyCall(name: string, args: readonly FormulaExpr<string, string>[]): string | undefined;
  /** Stored values, when the formula's table stores them. */
  evaluator: FormulaTableEvaluator;
}

export interface FormulaTableEvaluator {
  rangeStats(expr: FormulaTableRangeExpr): FormulaRangeStats | undefined;
  summaryCell(expr: FormulaTableRangeExpr): CellData | undefined;
  lookup(
    take: FormulaTableRangeExpr,
    where: FormulaTableRangeExpr,
    value: TableResult,
  ): TableResult;
  criteria(
    name: "COUNTIF" | "SUMIF" | "AVERAGEIF",
    where: FormulaTableRangeExpr,
    criteria: TableResult,
    values: FormulaTableRangeExpr | undefined,
  ): TableResult;
}

/** How a table read is written in messages: `tables.rates` for a schema formula. */
export type DescribeTable = (name: string) => string;
const describeSchemaTable: DescribeTable = (name) => `tables.${name}`;

function resolveBound(
  bindings: TableBindings,
  uses: readonly string[],
  expr: FormulaTableRangeExpr,
  describe: DescribeTable = describeSchemaTable,
) {
  const table = bindings.get(expr.table);
  if (!table) {
    if (!uses.includes(expr.table)) {
      throw new CrossTableError(
        `it reads tables.${expr.table}, which the schema does not declare. Add it with .uses({ ${expr.table}: schema }).`,
      );
    }
    throw new CrossTableError(
      `it reads tables.${expr.table}, but the table is not bound. Pass tables: { ${expr.table}: … } to .table().`,
    );
  }
  const columnIndex = table.columns.findIndex((column) => column.id === expr.columnId);
  if (columnIndex < 0) {
    throw new CrossTableError(
      `it reads column '${expr.columnId}' of ${describe(expr.table)}, but ${table.label} has no such column. Its columns: ${table.columns.map((column) => column.id).join(", ")}.`,
    );
  }
  const column = table.columns[columnIndex]!;
  if (expr.summary !== undefined) {
    if (
      table.kind === "excel-table"
        ? !column.hasTotals || expr.summary > 0
        : expr.summary >= column.summaryCount
    ) {
      throw new CrossTableError(
        table.kind === "excel-table"
          ? `it reads ${describe(expr.table)}.summary("${expr.columnId}"${expr.summary > 0 ? `, ${expr.summary}` : ""}), but ${table.label} is a native Excel table${column.hasTotals ? " with a single totals row: use index 0" : ` with no totals row cell for '${expr.columnId}'. Give the column a totalsRow and the table totalsRow: true`}.`
          : `it reads ${describe(expr.table)}.summary("${expr.columnId}", ${expr.summary}), but column '${expr.columnId}' of ${table.label} has ${column.summaryCount === 0 ? "no summary" : `${column.summaryCount} summary row${column.summaryCount > 1 ? "s" : ""} (indexes from 0)`}.`,
      );
    }
  }
  return { table, columnIndex, column };
}

/** A resolver for the formulas of one table, from its bindings. */
export function createFormulaTableResolver(params: {
  bindings: TableBindings;
  uses: readonly string[];
  nonce: string;
  /** How a table read is written in messages; `tables.<name>` by default. */
  describe?: DescribeTable;
}): FormulaTableResolver {
  const { bindings, uses, nonce } = params;
  const describe = params.describe ?? describeSchemaTable;
  const isEmptyReportRange = (expr: FormulaExpr<string, string>) => {
    if (expr.kind !== "table-range" || expr.summary !== undefined) return false;
    const { table } = resolveBound(bindings, uses, expr, describe);
    return table.kind === "report" && table.rowCount() === 0;
  };

  const groupedData = (expr: FormulaExpr<string, string>) => {
    if (expr.kind !== "table-range" || expr.summary !== undefined) return undefined;
    const bound = resolveBound(bindings, uses, expr, describe);
    return bound.table.grouped ? { ...bound, expr } : undefined;
  };
  const groupedError = (expr: FormulaTableRangeExpr, table: BoundTable, use: string) =>
    new CrossTableError(
      `${use} reads ${describe(expr.table)}.column("${expr.columnId}"), but ${table.label} groups its rows (groupBy): Excel would read its group label and subtotal rows too. sum(), average(), min(), max(), count() and countA() skip them; for this one, read a table without groupBy.`,
    );

  return {
    range(expr, a1 = false) {
      const { table, columnIndex, column } = resolveBound(bindings, uses, expr, describe);
      if (table.grouped && expr.summary === undefined) {
        throw groupedError(expr, table, a1 ? "a validation list" : "the formula");
      }
      if (table.kind === "excel-table" && !a1) {
        const header = `[${escapeStructuredReferenceHeader(column.headerLabel)}]`;
        return expr.summary === undefined
          ? `${table.excelTableName}[${header}]`
          : `${table.excelTableName}[[#Totals],${header}]`;
      }
      return placeholder(
        nonce,
        table.key,
        columnIndex,
        expr.summary === undefined ? "d" : `s${expr.summary}`,
      );
    },
    emptyCall(name, args) {
      if (args.some(isEmptyReportRange)) return emptyRangeResult(name);
      const grouped = args.map(groupedData).find((entry) => entry !== undefined);
      if (!grouped) return undefined;
      // A grouped table's data range is read through its record ranges, by the whole call.
      if (!(name in GROUPED_AGGREGATES) || args.length !== 1) {
        throw groupedError(grouped.expr, grouped.table, groupedCallName(name));
      }
      return placeholder(nonce, grouped.table.key, grouped.columnIndex, `a${name}`);
    },
    evaluator: {
      rangeStats(expr) {
        const { table, columnIndex } = resolveBound(bindings, uses, expr, describe);
        return table.data.stats(columnIndex);
      },
      summaryCell(expr) {
        const { table, columnIndex } = resolveBound(bindings, uses, expr, describe);
        return table.data.summary(columnIndex, expr.summary ?? 0);
      },
      lookup(take, where, value) {
        const taken = resolveBound(bindings, uses, take, describe);
        const found = resolveBound(bindings, uses, where, describe);
        if (taken.table !== found.table) return UNKNOWN_RESULT;
        if (taken.table.kind === "report" && taken.table.rowCount() === 0) {
          return new FormulaError("#N/A");
        }
        const index = taken.table.data.lookup(found.columnIndex, taken.columnIndex);
        return index ? index.find(value) : UNKNOWN_RESULT;
      },
      criteria(name, where, criteria, values) {
        const found = resolveBound(bindings, uses, where, describe);
        const summed = values ? resolveBound(bindings, uses, values, describe) : found;
        if (summed.table !== found.table) return UNKNOWN_RESULT;
        const index = found.table.data.criteria(found.columnIndex, summed.columnIndex);
        return index ? index.compute(name, criteria) : UNKNOWN_RESULT;
      },
    },
  };
}

/** The bound-table reads of formulas, as the column pairs a streamed table must keep. */
export interface TableNeeds {
  stats: Set<number>;
  lookups: Set<string>;
  criteria: Set<string>;
}

/**
 * The folded data `exprs` read from each bound table: the columns aggregated, the lookups and the
 * criteria functions. A streamed table registers these before its rows are committed.
 */
export function collectTableNeeds(
  exprs: readonly FormulaExpr<string, string>[],
  bindings: TableBindings,
  uses: readonly string[],
  describe: DescribeTable = describeSchemaTable,
): Map<BoundTable, TableNeeds> {
  const needs = new Map<BoundTable, TableNeeds>();
  const needsOf = (table: BoundTable) => {
    let entry = needs.get(table);
    if (!entry) {
      entry = { stats: new Set(), lookups: new Set(), criteria: new Set() };
      needs.set(table, entry);
    }
    return entry;
  };
  const visit = (expr: FormulaExpr<string, string>) => {
    if (expr.kind === "binary") {
      visit(expr.left);
      visit(expr.right);
      return;
    }
    if (expr.kind !== "function") {
      if (expr.kind === "table-range" && expr.summary === undefined) {
        const { table, columnIndex } = resolveBound(bindings, uses, expr, describe);
        needsOf(table).stats.add(columnIndex);
      } else if (expr.kind === "table-range") {
        resolveBound(bindings, uses, expr, describe);
      }
      return;
    }
    const [first, second, third] = expr.args;
    if (expr.name === "INDEX" && first?.kind === "table-range" && second?.kind === "function") {
      const where = second.args[1];
      if (second.name === "MATCH" && where?.kind === "table-range") {
        const take = resolveBound(bindings, uses, first, describe);
        const found = resolveBound(bindings, uses, where, describe);
        if (take.table === found.table) {
          needsOf(take.table).lookups.add(`${found.columnIndex}:${take.columnIndex}`);
        }
        visit(second.args[0]!);
        return;
      }
    }
    if (
      (expr.name === "COUNTIF" || expr.name === "SUMIF" || expr.name === "AVERAGEIF") &&
      first?.kind === "table-range"
    ) {
      const found = resolveBound(bindings, uses, first, describe);
      const values =
        third?.kind === "table-range" ? resolveBound(bindings, uses, third, describe) : found;
      if (values.table === found.table) {
        needsOf(found.table).criteria.add(`${found.columnIndex}:${values.columnIndex}`);
      }
      if (second) visit(second);
      return;
    }
    expr.args.forEach(visit);
  };
  exprs.forEach(visit);
  return needs;
}

/** Whether any of `exprs` reads another table. */
export function readsOtherTables(exprs: readonly FormulaExpr<string, string>[]) {
  return exprs.some((expr) => collectTableRanges(expr).length > 0);
}

/**
 * Folded data of a table, fed one row at a time. Only the registered folds are kept: column
 * statistics, lookup indexes and criteria totals.
 */
export class FoldedTableData implements BoundTableData {
  private readonly statsByColumn = new Map<number, StatsAccumulator>();
  private readonly lookups = new Map<string, LookupIndex>();
  private readonly criteriaIndexes = new Map<string, CriteriaIndex>();
  private readonly summaries = new Map<string, CellData>();
  private fed = false;

  /** Registers folds. Rows fed before a fold is registered are not in it. */
  register(needs: TableNeeds) {
    for (const column of needs.stats) {
      if (!this.statsByColumn.has(column)) this.statsByColumn.set(column, new StatsAccumulator());
    }
    for (const pair of needs.lookups) {
      if (!this.lookups.has(pair)) this.lookups.set(pair, new LookupIndex());
    }
    for (const pair of needs.criteria) {
      if (!this.criteriaIndexes.has(pair)) this.criteriaIndexes.set(pair, new CriteriaIndex());
    }
  }

  get hasFolds() {
    return this.statsByColumn.size + this.lookups.size + this.criteriaIndexes.size > 0;
  }

  get started() {
    return this.fed;
  }

  /** One data row, its cells in column order. */
  feed(cells: readonly CellData[]) {
    this.fed = true;
    for (const [column, accumulator] of this.statsByColumn) accumulator.feed(cells[column] ?? null);
    for (const [pair, index] of this.lookups) {
      const [where, take] = pair.split(":").map(Number) as [number, number];
      index.feed(cells[where] ?? null, cells[take] ?? null);
    }
    for (const [pair, index] of this.criteriaIndexes) {
      const [where, value] = pair.split(":").map(Number) as [number, number];
      index.feed(cells[where] ?? null, cells[value] ?? null);
    }
  }

  setSummary(columnIndex: number, index: number, value: CellData) {
    this.summaries.set(`${columnIndex}:${index}`, value);
  }

  stats(columnIndex: number) {
    return this.statsByColumn.get(columnIndex)?.stats;
  }

  lookup(whereIndex: number, takeIndex: number) {
    return this.lookups.get(`${whereIndex}:${takeIndex}`);
  }

  criteria(whereIndex: number, valueIndex: number) {
    return this.criteriaIndexes.get(`${whereIndex}:${valueIndex}`);
  }

  summary(columnIndex: number, index: number) {
    return this.summaries.get(`${columnIndex}:${index}`);
  }
}

/**
 * Orders sheets by their `place`: right before or right after the sheet they name. Sheets keep
 * their declaration order otherwise. A name no sheet has, or a loop, throws.
 */
export function orderSheetTabs<
  TSheet extends { name: string; place?: { side: "before" | "after"; target: string } },
>(sheets: readonly TSheet[]): TSheet[] {
  if (!sheets.some((sheet) => sheet.place !== undefined)) return [...sheets];
  const byName = new Map<string, TSheet[]>();
  for (const sheet of sheets) {
    byName.set(sheet.name, [...(byName.get(sheet.name) ?? []), sheet]);
  }
  const before = new Map<TSheet, TSheet[]>();
  const after = new Map<TSheet, TSheet[]>();
  for (const sheet of sheets) {
    if (!sheet.place) continue;
    const { side, target } = sheet.place;
    const targets = byName.get(target);
    if (!targets) {
      throw new Error(
        `Sheet '${sheet.name}' has place: { ${side}: '${target}' }, but the workbook has no sheet named '${target}'. Sheets: ${sheets.map((other) => other.name).join(", ")}.`,
      );
    }
    if (targets.length > 1) {
      throw new Error(
        `Sheet '${sheet.name}' has place: { ${side}: '${target}' }, but several sheets are named '${target}'.`,
      );
    }
    const into = side === "before" ? before : after;
    into.set(targets[0]!, [...(into.get(targets[0]!) ?? []), sheet]);
  }
  const placed = new Set<TSheet>();
  const visiting = new Set<TSheet>();
  const order: TSheet[] = [];
  // A sheet comes after the sheets placed before it and before the sheets placed after it, each
  // group in declaration order.
  const place = (sheet: TSheet) => {
    if (placed.has(sheet)) return;
    if (visiting.has(sheet)) {
      throw new Error(
        `Sheets ${[...visiting].map((other) => `'${other.name}'`).join(", ")} are placed next to each other in a loop.`,
      );
    }
    visiting.add(sheet);
    for (const dependent of before.get(sheet) ?? []) place(dependent);
    visiting.delete(sheet);
    placed.add(sheet);
    order.push(sheet);
    visiting.add(sheet);
    for (const dependent of after.get(sheet) ?? []) place(dependent);
    visiting.delete(sheet);
  };
  for (const sheet of sheets) {
    if (sheet.place === undefined) place(sheet);
  }
  for (const sheet of sheets) {
    if (!placed.has(sheet)) {
      throw new Error(
        `Sheet '${sheet.name}' is placed next to a sheet that is placed next to it: the places form a loop.`,
      );
    }
  }
  return order;
}

/** Where each table of a laid-out workbook sits, for the placeholders of the tables it is read by. */
export function locateTables<
  TTable extends LayoutTableLike & {
    planner: { rows: { length: number } };
    rowGroups?: unknown;
    recordRowRanges?: ReadonlyArray<readonly [number, number]>;
  },
>(
  layouts: ReadonlyArray<{ tables: readonly PositionedTable<TTable>[] }>,
  worksheetNames: readonly string[],
): Map<TTable, BoundTableLocation> {
  const locations = new Map<TTable, BoundTableLocation>();
  // The sheets' layouts include their blocks, which push tables down or right.
  layouts.forEach((layout, sheetIndex) => {
    for (const positioned of layout.tables) {
      const table = positioned.table;
      const bodyRowOffset = table.excelTable
        ? 1
        : buildReportChrome({
            columns: table.planner.columns.map((column) => ({
              groupPath: column.groupPath ?? [],
            })),
            title: table.title,
            render: table.render,
          }).bodyRowOffset;
      const bodyRow = positioned.rowOffset + bodyRowOffset;
      const bodyRowCount = tableBodyRowCount(table, table.planner.rows.length);
      const summaryRows = table.excelTable
        ? table.excelTable.totalsRow
          ? [bodyRow + bodyRowCount]
          : []
        : groupSummaryRows(table.summaries).map(
            (_, index) => bodyRow + table.planner.rows.length + index,
          );
      const recordRanges = table.rowGroups
        ? // A streamed table keeps its ranges; a buffered one has its rows.
          (table.recordRowRanges ??
          recordRowRanges(table.planner.rows as ReadonlyArray<{ group?: unknown }>))
        : undefined;
      locations.set(table, {
        worksheetName: worksheetNames[sheetIndex]!,
        bodyRow,
        bodyRowCount,
        columnOffset: positioned.columnOffset,
        summaryRows,
        ...(recordRanges ? { recordRanges } : {}),
      });
    }
  });
  return locations;
}

/**
 * Checks the names bound against the names the schema declares with `.uses()`, when the table is
 * declared, so a missing or extra name is reported at the call that has it.
 */
export function checkTableBindingNames(
  tableId: string,
  uses: readonly string[] | undefined,
  bound: Record<string, unknown> | undefined,
) {
  const declared = uses ?? [];
  if (!bound) {
    if (declared.length > 0) {
      throw new Error(
        `Table '${tableId}': its schema reads ${declared.map((name) => `'${name}'`).join(", ")} (.uses()). Bind each one with the tables option, such as tables: ({ refs }) => ({ ${declared[0]}: refs.sheet("…").table("…") }).`,
      );
    }
    return;
  }
  if (typeof bound !== "object" || bound === null || Array.isArray(bound)) {
    throw new Error(`Table '${tableId}': tables must give an object of tables, by name.`);
  }
  const missing = declared.filter((name) => !(name in bound));
  const extra = Object.keys(bound).filter((name) => !declared.includes(name));
  if (missing.length > 0) {
    throw new Error(
      `Table '${tableId}': tables does not bind ${missing.map((name) => `'${name}'`).join(", ")}, which its schema reads (.uses()).`,
    );
  }
  if (extra.length > 0) {
    throw new Error(
      `Table '${tableId}': tables binds ${extra.map((name) => `'${name}'`).join(", ")}, which its schema does not read. ${declared.length > 0 ? `It reads ${declared.map((name) => `'${name}'`).join(", ")}.` : "Declare the tables it reads with .uses() on the schema."}`,
    );
  }
}
