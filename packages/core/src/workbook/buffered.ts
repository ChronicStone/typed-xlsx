import { storesFormulaValues, type WorkbookFormulaValues } from "./internal/formula-values";
import { assertWorkbookProperties, type WorkbookProperties } from "../ooxml/doc-props";
import { applyColumnTimeZones, createWallClock, type TimeZone } from "../time-zone";
import { planRows, resolveColumns, type ResolvedColumn } from "../planner/rows";
import {
  assertRowGroupReducersNotCounted,
  planRowGroups,
  recordRowRanges,
  resolveRowGroupLevels,
  rowGroupSubtotalIndexes,
} from "../row-groups/plan";
import type { AnyRowGroupLevel } from "../row-groups/types";
import { normalizeSummaryInput } from "../summary/builder";
import { buildWorksheetConditionalFormatting } from "../styles/conditional-runtime";
import { buildWorksheetDataValidations } from "../validation/runtime";
import { buildBufferedWorkbookXlsx, buildBufferedWorkbookXlsxAsync } from "../ooxml/package";
import { compileFlatBody } from "./internal/buffered-fast";
import type {
  BufferedExcelTablePart,
  BufferedSheetPlan,
  BufferedTableInput,
  BufferedTablePlan,
  BufferedWorkbookPlan,
  SheetLayoutOptions,
  SheetViewOptions,
  WorkbookProtectionInput,
  WorksheetHyperlink,
  WorksheetImage,
} from "./types";
import { resolveSheetProtection as resolveProtection, resolveWorkbookProtection } from "./types";
import { resolveSheetSetup, type SheetPlace, type SheetSetupInput } from "./internal/sheet-setup";
import type { SheetPrintOptions, SheetVisibility } from "../print/types";
import { applyColumnSelection } from "./internal/selection";
import { clipColumnHeaders } from "./internal/text-overflow";
import { computeSummaries } from "./internal/summaries";
import { resolveAutoFilter, widenColumnsForFilterButtons } from "./internal/auto-filter";
import { layoutSheet } from "./internal/layout";
import { prepareSheetBlocks } from "../block/render";
import {
  createFormulaRangeStats,
  stepFormulaRangeStats,
  type FormulaRangeStats,
} from "../formula/evaluate";
import { planBlock, type BlockPlan } from "../block/plan";
import { createBlockFormulaFunctions, createBlockRefs } from "../block/refs";
import type { BlockRefs, BlockSpec } from "../block/types";
import {
  assertSheetFitsExcel,
  assertUniqueColumnIds,
  createExcelTableNameRegistry,
  type TextOverflowPolicy,
} from "./internal/limits";
import { resolveExcelTableName, resolveExcelTableOptions } from "./internal/excel-table";
import { toCellRef } from "../ooxml/cells";
import {
  createSheetHyperlinkBudget,
  hyperlinkFormulaCell,
  routeHyperlink,
  type SheetHyperlinkBudget,
} from "./internal/hyperlinks";
import { resolveSubRowGroups } from "../ooxml/worksheet-parts";
import type { TableNote } from "./internal/notes";
import { resolveTableCellPadding, resolveTableStyleDefaultsWithTheme } from "../styles/defaults";
import { resolveLazyRichText, resolveLazyText } from "../text";
import type { SchemaContext } from "../schema/builder";
import { missingCoreFeature, type BufferedFeatures } from "./internal/features";
import type { ChartPlan, ChartRefs, ChartSpec } from "../chart/types";
import type { PivotPlan, PivotSpec } from "../pivot/types";
import { createTableRefs, tableSourceOf, type TableSourceRef } from "./internal/table-source";
import {
  createCrossTableNonce,
  createFormulaTableResolver,
  orderSheetTabs,
  checkTableBindingNames,
  type BoundTable,
  type BoundTableData,
  type FormulaTableResolver,
  type TableBindings,
} from "./internal/cross-table";
import { CriteriaIndex, LookupIndex } from "../formula/table-data";
import { formulaCellResult, isFormulaCell, type CellData } from "../cell-data";
import { resolveSummaryValue } from "./internal/summaries";
import { summarizeExcelTotalsRowValues } from "./internal/totals-row";

function isBufferedExcelTableInput<
  T extends object,
  TColumnId extends string,
  TSchemaContext extends SchemaContext,
>(
  table: BufferedTableInput<T, TColumnId, TSchemaContext>,
): table is import("./types").BufferedExcelTableInput<T, TColumnId, TSchemaContext> {
  return table.schema.kind === "excel-table";
}

/**
 * The table's `<hyperlink>` records. A link routed to a `HYPERLINK()` formula (past the sheet's
 * limit, or asked for) replaces its cell's value instead.
 */
function collectPlannerHyperlinks<T extends object>(
  planner: ReturnType<typeof planRows<T>>,
  budget: SheetHyperlinkBudget,
  sheetName: string,
  /** A grouped table's input position of each record, which errors name instead of its sheet row. */
  recordOrder?: readonly number[],
): WorksheetHyperlink[] {
  if (!planner.columns.some((column) => column.hyperlink !== undefined)) return [];
  const hyperlinks: WorksheetHyperlink[] = [];
  for (const row of planner.rows) {
    const dataRow = recordOrder ? recordOrder[row.logicalRowIndex]! + 1 : row.physicalRowIndex + 1;
    row.cells.forEach((cell, columnIndex) => {
      const hyperlink = cell.hyperlink;
      if (!hyperlink) return;
      if (routeHyperlink(budget, hyperlink, sheetName, cell.columnId, dataRow) === "link") {
        hyperlinks.push({
          ref: toCellRef(row.physicalRowIndex + 1, columnIndex),
          target: hyperlink.target,
          tooltip: hyperlink.tooltip,
        });
        return;
      }
      // The lower rows of a value merged across the record need no link of their own.
      if (cell.subRowIndex > 0 && cell.value === null) return;
      cell.value = hyperlinkFormulaCell(hyperlink.target, cell.value, cell.columnId);
    });
  }
  return hyperlinks;
}

function collectPlannerImages<T extends object>(
  planner: ReturnType<typeof planRows<T>>,
): WorksheetImage[] {
  if (!planner.columns.some((column) => column.image !== undefined)) return [];
  const images: WorksheetImage[] = [];
  for (const row of planner.rows) {
    for (let columnIndex = 0; columnIndex < row.cells.length; columnIndex += 1) {
      const cell = row.cells[columnIndex]!;
      if (!cell.image) continue;
      images.push({
        row: row.physicalRowIndex + 1,
        column: columnIndex,
        data: cell.image.data,
        mediaType: cell.image.mediaType,
        alt: cell.image.alt,
        size: cell.image.size,
        padding: cell.image.padding,
      });
    }
  }
  return images;
}

function collectPlannerNotes<T extends object>(
  planner: ReturnType<typeof planRows<T>>,
): TableNote[] | undefined {
  if (!planner.columns.some((column) => column.note !== undefined)) return undefined;
  return planner.rows.flatMap((row) =>
    row.cells.flatMap((cell, columnIndex) =>
      cell.note ? [{ ...cell.note, row: row.physicalRowIndex + 1, column: columnIndex }] : [],
    ),
  );
}

type PlanMode = "inspect" | "export" | "flat-export";

function planTable<
  T extends object,
  TColumnId extends string,
  TSchemaContext extends SchemaContext,
>(
  id: string,
  table: BufferedTableInput<T, TColumnId, TSchemaContext>,
  textOverflow: TextOverflowPolicy | undefined,
  rightToLeft: boolean | undefined,
  sheetName: string,
  hyperlinkBudget: SheetHyperlinkBudget,
  formulaValues: WorkbookFormulaValues | undefined,
  timeZone: TimeZone | undefined,
  crossTables?: FormulaTableResolver,
  mode: PlanMode = "inspect",
): BufferedTablePlan<T> {
  const context = "context" in table ? table.context : undefined;
  const defaults = resolveTableStyleDefaultsWithTheme({
    schemaTheme: table.schema.theme,
    tableTheme: table.theme,
    defaults: table.defaults,
    rightToLeft,
  });
  const selectedColumns = applyColumnTimeZones(
    applyColumnSelection(resolveColumns(table.schema, context, table.select), table.select),
    timeZone,
  );
  assertUniqueColumnIds(id, selectedColumns);
  // A native table's headers name its columns, so only a report table's headers are cut.
  const resolvedColumns =
    table.schema.kind === "excel-table"
      ? selectedColumns
      : clipColumnHeaders(selectedColumns, textOverflow);
  const cellPadding = resolveTableCellPadding(defaults, resolvedColumns, context);
  const excelTableName = isBufferedExcelTableInput(table)
    ? resolveExcelTableName(table.name, id)
    : undefined;
  const storeFormulaValues = storesFormulaValues(formulaValues, table.schema.kind);
  const grouped = planTableRowGroups(id, table, resolvedColumns, context);
  const rows = grouped?.rows ?? table.rows;
  const candidate =
    mode === "flat-export" &&
    !grouped &&
    !("groupSubRows" in table && table.groupSubRows) &&
    !("totalsRow" in table && table.totalsRow)
      ? compileFlatBody(
          {
            columns: resolvedColumns,
            ctx: context,
            formulaMode: table.schema.kind,
            excelTableName,
            paddingWidths: cellPadding.widths,
          },
          rows,
        )
      : undefined;
  const compiledBody = candidate?.compiledBody;
  const planner = planRows(
    {
      kind: table.schema.kind,
      columns: resolvedColumns,
      context,
      excelTableName,
      textOverflow,
      paddingWidths: cellPadding.widths,
      storeFormulaValues,
      measureHeightAtWrite: mode !== "inspect",
      preparedColumns: candidate?.preparedColumns,
      ...(grouped ? { rowGroups: grouped.layout } : {}),
      ...(crossTables ? { tables: crossTables } : {}),
    },
    compiledBody ? [] : rows,
  );
  const bodyRowCount = compiledBody ? rows.length : planner.rows.length;
  // A grouped table's conditional formats and validations skip its label and subtotal rows.
  const rowRanges = grouped ? recordRowRanges(planner.rows) : undefined;

  if (isBufferedExcelTableInput(table)) {
    // `title` and `render` are not Excel table options since 6.0; still checked for JavaScript callers.
    const chrome = table as {
      title?: Parameters<typeof resolveLazyText>[0];
      render?: { groupHeaders?: boolean };
    };
    if (resolveLazyText(chrome.title, { ctx: context as never })) {
      throw new Error(
        "Excel-table mode does not support rendered title rows. Use report mode for table chrome.",
      );
    }
    if (chrome.render?.groupHeaders) {
      throw new Error(
        "Excel-table mode does not support grouped header rendering. Use report mode for structural header bands.",
      );
    }

    const excelTable = resolveExcelTableOptions({
      autoFilter: table.autoFilter,
      columns: resolvedColumns,
      context,
      hasMerges: planner.merges.length > 0,
      id,
      name: table.name,
      style: table.style,
      totalsRow: table.totalsRow,
      textOverflow,
      ...(crossTables ? { tables: crossTables } : {}),
    });
    if (excelTable.autoFilter) {
      widenColumnsForFilterButtons(planner.stats.columnWidths, resolvedColumns);
    }

    return {
      id,
      context,
      rowCount: table.rows.length,
      records: rows,
      ...(compiledBody ? { compiledBody } : {}),
      planner,
      defaults,
      cellPadding,
      theme: table.theme ?? table.schema.theme,
      summaries: [],
      hyperlinks: collectPlannerHyperlinks(planner, hyperlinkBudget, sheetName),
      images: collectPlannerImages(planner),
      notes: collectPlannerNotes(planner),
      conditionalFormatting: buildWorksheetConditionalFormatting({
        columns: resolvedColumns,
        rowStart: 1,
        rowEnd: bodyRowCount,
        columnOffset: 0,
        mode: table.schema.kind,
        visualDefaults: defaults,
        rowRules: table.schema.rows?.conditionalStyle,
      }),
      dataValidations: buildWorksheetDataValidations({
        columns: resolvedColumns,
        rowStart: 1,
        rowEnd: bodyRowCount,
        columnOffset: 0,
        mode: table.schema.kind,
        ...(crossTables ? { tables: crossTables } : {}),
      }),
      autoFilter: false,
      excelTable,
      ...(crossTables ? { crossTables } : {}),
    };
  }

  const reportTable = table;
  const title = resolveLazyRichText(reportTable.title, { ctx: context as never });
  const summaries = computeSummaries(resolvedColumns, rows, context);
  const autoFilter = resolveAutoFilter({
    autoFilter: reportTable.autoFilter,
    merges: planner.merges,
    tableId: id,
    mode: "buffered",
  });
  if (autoFilter) {
    widenColumnsForFilterButtons(planner.stats.columnWidths, resolvedColumns);
  }
  return {
    id,
    title,
    context,
    render: reportTable.render,
    rowCount: table.rows.length,
    records: rows,
    ...(compiledBody ? { compiledBody } : {}),
    planner,
    defaults,
    cellPadding,
    theme: table.theme ?? table.schema.theme,
    summaries,
    storeFormulaValues,
    hyperlinks: collectPlannerHyperlinks(planner, hyperlinkBudget, sheetName, grouped?.order),
    images: collectPlannerImages(planner),
    notes: collectPlannerNotes(planner),
    conditionalFormatting: buildWorksheetConditionalFormatting({
      columns: resolvedColumns,
      rowStart: 1,
      rowEnd: bodyRowCount,
      rowRanges,
      columnOffset: 0,
      mode: table.schema.kind,
      visualDefaults: defaults,
      rowRules: table.schema.rows?.conditionalStyle,
    }),
    dataValidations: buildWorksheetDataValidations({
      columns: resolvedColumns,
      rowStart: 1,
      rowEnd: bodyRowCount,
      rowRanges,
      columnOffset: 0,
      mode: table.schema.kind,
      ...(crossTables ? { tables: crossTables } : {}),
    }),
    autoFilter,
    ...(reportTable.groupSubRows
      ? { subRowGroups: resolveSubRowGroups(reportTable.groupSubRows) }
      : {}),
    ...(grouped ? { rowGroups: grouped.levels } : {}),
    ...(crossTables ? { crossTables } : {}),
  };
}

/** Gives every block its KPI formulas and theme styles. Returns whether a KPI reads a table. */
function prepareBufferedBlocks(
  sheets: readonly BufferedSheetPlan[],
  crossTables: BufferedCrossTables,
  formulaValues: WorkbookFormulaValues | undefined,
) {
  let readsTables = false;
  for (const sheet of sheets) {
    if (!sheet.blocks?.length) continue;
    prepareSheetBlocks({
      sheet: sheet.name,
      blocks: sheet.blocks,
      tableThemes: new Map(sheet.tables.map((table) => [table.id, table.theme])),
      firstTableTheme: sheet.tables[0]?.theme,
      rightToLeft: sheet.view?.rightToLeft,
      tables: (sheetName, table) => {
        readsTables = true;
        return crossTables.find(sheetName, table);
      },
      records: (sheetName, table) => crossTables.records(sheetName, table),
      nonce: crossTables.nonce,
      formulaValues,
    });
  }
  return readsTables;
}

/** Orders a grouped table's records and lists its label and subtotal rows. */
function planTableRowGroups<T extends object>(
  id: string,
  table: BufferedTableInput<T, string, any>,
  columns: ResolvedColumn<T>[],
  context: SchemaContext | undefined,
) {
  const groupBy = (table as { groupBy?: readonly AnyRowGroupLevel[] }).groupBy;
  if (!groupBy || groupBy.length === 0) return undefined;
  if (isBufferedExcelTableInput(table)) {
    throw new Error(
      `Table '${id}': an Excel table cannot hold label or subtotal rows, so it has no groupBy. Use a report schema (createSchema) to group rows.`,
    );
  }
  const subRows = table.groupSubRows ? resolveSubRowGroups(table.groupSubRows) : undefined;
  const levels = resolveRowGroupLevels({ tableId: id, levels: groupBy, columns, subRows })!;
  const summaryDefinitions = columns.map((column) => normalizeSummaryInput(column.summary));
  const plan = planRowGroups({
    tableId: id,
    levels,
    sortBy: groupBy.map((level) => level.sort),
    columns,
    rows: table.rows,
    ctx: context,
    subtotalIndexes: rowGroupSubtotalIndexes(summaryDefinitions),
    ...(subRows ? { subRows } : {}),
    summarize: (records) => computeSummaries(columns, records, context),
  });
  assertRowGroupReducersNotCounted({
    tableId: id,
    groups: plan.groups,
    formulaColumns: new Set(
      columns
        .filter((_, index) => summaryDefinitions[index]?.some((definition) => definition.formula))
        .map((column) => column.id),
    ),
  });
  return { ...plan, levels };
}

/** The `tables` option of `.table()`: the bound table of each name the schema uses. */
type TableBindingInput = (args: { refs: ReturnType<typeof createTableRefs> }) => unknown;

/** Stored-value data of a planned table, folded from its rows the first time a formula asks. */
function plannedTableData(table: BufferedTablePlan<any>): BoundTableData {
  const stats = new Map<number, FormulaRangeStats>();
  const lookups = new Map<string, LookupIndex>();
  const criteria = new Map<string, CriteriaIndex>();
  const cell = (row: (typeof table.planner.rows)[number], column: number): CellData =>
    row.cells[column]?.value ?? null;
  // Label and subtotal rows of a grouped table are not records.
  const records = table.planner.rows.filter((row) => !row.group);
  const columnStats = (column: number) => {
    let entry = stats.get(column);
    if (!entry) {
      entry = createFormulaRangeStats();
      for (const row of records) stepFormulaRangeStats(entry, cell(row, column));
      stats.set(column, entry);
    }
    return entry;
  };

  return {
    stats: columnStats,
    lookup(where, take) {
      const key = `${where}:${take}`;
      let entry = lookups.get(key);
      if (!entry) {
        entry = new LookupIndex();
        for (const row of records) entry.feed(cell(row, where), cell(row, take));
        lookups.set(key, entry);
      }
      return entry;
    },
    criteria(where, value) {
      const key = `${where}:${value}`;
      let entry = criteria.get(key);
      if (!entry) {
        entry = new CriteriaIndex();
        for (const row of records) entry.feed(cell(row, where), cell(row, value));
        criteria.set(key, entry);
      }
      return entry;
    },
    summary(column, index) {
      const resolved = table.planner.columns[column];
      if (!resolved) return undefined;
      if (table.excelTable) {
        const totalsRow = table.excelTable.totalsRowColumns[column]?.totalsRow;
        if (!totalsRow || "label" in totalsRow || index > 0) return undefined;
        return (
          summarizeExcelTotalsRowValues(
            records.map((row) => cell(row, column)),
            totalsRow.function,
          ) ?? undefined
        );
      }
      const planned = table.summaries.find(
        (summary) => summary.columnId === resolved.id && summary.summaryIndex === index,
      );
      const definition = resolved.summary?.[index];
      if (!planned || !definition) return undefined;
      if (!definition.formula) return planned.value;
      try {
        const value = resolveSummaryValue({
          definition,
          value: planned.value,
          formulaContext: {
            startRow: 1,
            endRow: table.planner.rows.length,
            column: 0,
            ...(table.crossTables ? { tables: table.crossTables } : {}),
          },
          rangeStats: () => columnStats(column),
        });
        if (!isFormulaCell(value)) return value;
        return formulaCellResult(value) === undefined ? undefined : value;
      } catch {
        return undefined;
      }
    },
  };
}

/** Every table planned so far, so later tables can read them. */
class BufferedCrossTables {
  readonly nonce = createCrossTableNonce();
  /** Tables by placeholder key. */
  readonly placed = new Map<number, BufferedTablePlan<any>>();
  private readonly byName = new Map<string, BoundTable[]>();
  private readonly sheetCounts = new Map<string, number>();
  private nextKey = 0;

  addSheet(name: string) {
    this.sheetCounts.set(name, (this.sheetCounts.get(name) ?? 0) + 1);
  }

  register(sheet: string, id: string, table: BufferedTablePlan<any>) {
    const key = this.nextKey++;
    const bound: BoundTable = {
      key,
      label: `table '${id}' on sheet '${sheet}'`,
      kind: table.excelTable ? "excel-table" : "report",
      ...(table.excelTable ? { excelTableName: table.excelTable.name } : {}),
      columns: table.planner.columns.map((column, columnIndex) => {
        const totalsRow = table.excelTable?.totalsRow
          ? table.excelTable.totalsRowColumns[columnIndex]?.totalsRow
          : undefined;
        return {
          id: column.id,
          headerLabel: column.headerLabel,
          summaryCount: table.excelTable ? 0 : (column.summary?.length ?? 0),
          hasTotals: Boolean(totalsRow && !("label" in totalsRow)),
        };
      }),
      rowCount: () => table.planner.rows.length,
      data: plannedTableData(table),
      ...(table.rowGroups ? { grouped: true } : {}),
    };
    const name = `${sheet}\u0000${id}`;
    this.byName.set(name, [...(this.byName.get(name) ?? []), bound]);
    this.placed.set(key, table);
  }

  /** The records of table `id` of sheet `sheet`, for a block's `reduce`. */
  records(sheet: string, id: string): readonly unknown[] | undefined {
    const bound = this.find(sheet, id);
    return bound ? this.placed.get(bound.key)?.records : undefined;
  }

  /** The table `id` of sheet `sheet`, for a block KPI; `undefined` when there is none. */
  find(sheet: string, id: string): BoundTable | undefined {
    if ((this.sheetCounts.get(sheet) ?? 0) > 1) {
      throw new Error(
        `Sheet '${sheet}' is declared more than once, so a block KPI cannot tell which of them it reads.`,
      );
    }
    const found = this.byName.get(`${sheet}\u0000${id}`) ?? [];
    if (found.length > 1) {
      throw new Error(`Sheet '${sheet}' has several tables with id '${id}'.`);
    }
    return found[0];
  }

  bind(reader: string, sources: Record<string, unknown>): TableBindings {
    const bindings = new Map<string, BoundTable>();
    for (const [name, value] of Object.entries(sources)) {
      const source = tableSourceOf(value) as TableSourceRef | undefined;
      if (!source || typeof source.sheet !== "string" || typeof source.table !== "string") {
        throw new Error(
          `Table '${reader}': tables.${name} must be a table from refs, such as refs.sheet("Rates").table("fx").`,
        );
      }
      if ((this.sheetCounts.get(source.sheet) ?? 0) > 1) {
        throw new Error(
          `Table '${reader}': tables.${name} names sheet '${source.sheet}', which is declared more than once.`,
        );
      }
      const found = this.byName.get(`${source.sheet}\u0000${source.table}`) ?? [];
      if (found.length !== 1) {
        throw new Error(
          found.length === 0
            ? `Table '${reader}': tables.${name} is table '${source.table}' on sheet '${source.sheet}', which is not declared before it. Declare the table it reads first.`
            : `Table '${reader}': sheet '${source.sheet}' has several tables with id '${source.table}'.`,
        );
      }
      bindings.set(name, found[0]!);
    }
    return bindings;
  }
}

class BufferedSheetBuilder {
  private readonly tables: Array<{
    id: string;
    input: BufferedTableInput<any, string, any>;
    /** Tables bound with the `tables` option, by name. */
    sources?: Record<string, unknown>;
  }> = [];
  private readonly charts: ChartPlan[] = [];
  private readonly pivots: PivotPlan[] = [];
  private readonly blocks: BlockPlan[] = [];
  private layout: SheetLayoutOptions | undefined;
  private view: SheetViewOptions | undefined;
  private protection: ReturnType<typeof resolveProtection> | undefined;
  private state: SheetVisibility | undefined;
  private print: SheetPrintOptions | undefined;
  /** Name of the sheet this one's tab comes before. */
  place: SheetPlace | undefined;

  constructor(
    private readonly name: string,
    private readonly textOverflow?: TextOverflowPolicy,
    private readonly formulaValues?: WorkbookFormulaValues,
    private readonly timeZone?: TimeZone,
    private readonly features: BufferedFeatures = {},
  ) {}

  private chartRefs() {
    const charts = this.features.charts ?? missingCoreFeature("Charts and pivot tables");
    return charts.createRefs(this.name);
  }

  options(options: SheetSetupInput) {
    const setup = resolveSheetSetup(this.name, options);
    this.layout = setup.layout;
    this.view = setup.view;
    this.protection = setup.protection;
    this.state = setup.state;
    this.print = setup.print;
    this.place = setup.place;
    return this;
  }

  get sheetName() {
    return this.name;
  }

  canWriteFlatBody() {
    return (
      this.tables.length === 1 &&
      !this.tables[0]!.sources &&
      !this.blocks.length &&
      !this.charts.length &&
      !this.pivots.length
    );
  }

  table<T extends object, TColumnId extends string, TSchemaContext extends SchemaContext>(
    id: string,
    input: BufferedTableInput<T, TColumnId, TSchemaContext>,
  ) {
    const binding = (input as { tables?: TableBindingInput }).tables;
    if (binding !== undefined && typeof binding !== "function") {
      throw new Error(
        `Table '${id}': tables takes a callback, such as tables: ({ refs }) => ({ rates: refs.sheet("Rates").table("fx") }).`,
      );
    }
    const sources = binding?.({ refs: createTableRefs(this.name) }) as
      | Record<string, unknown>
      | undefined;
    checkTableBindingNames(id, input.schema.uses, sources);
    this.tables.push({ id, input, ...(sources ? { sources } : {}) });
    return this;
  }

  block(
    id: string,
    build: (args: {
      refs: BlockRefs<any, string>;
      fx: ReturnType<typeof createBlockFormulaFunctions>;
    }) => BlockSpec,
  ) {
    if (typeof build !== "function") {
      throw new Error(
        `Block "${id}": pass a callback that returns the block, such as () => ({ title: "Sales" }).`,
      );
    }
    this.blocks.push(
      planBlock({
        id,
        spec: build({ refs: createBlockRefs(this.name), fx: createBlockFormulaFunctions() }),
        sheet: this.name,
        declared: new Set([
          ...this.tables.map((table) => table.id),
          ...this.blocks.map((block) => block.id),
        ]),
        tablesBefore: this.tables.length,
      }),
    );
    return this;
  }

  pivot(id: string, build: (args: { refs: ChartRefs<any, string> }) => PivotSpec) {
    const spec = build({ refs: this.chartRefs() });
    if (spec?.kind !== "pivot-spec") {
      throw new Error(`Pivot "${id}": return refs.table(id).pivot({ ... }) from the callback.`);
    }
    this.pivots.push({ id, spec });
    return this;
  }

  chart(id: string, build: (args: { refs: ChartRefs<any, string> }) => ChartSpec) {
    this.charts.push({ id, spec: build({ refs: this.chartRefs() }) });
    return this;
  }

  build(crossTables: BufferedCrossTables, mode: PlanMode): BufferedSheetPlan {
    const hyperlinkBudget = createSheetHyperlinkBudget();
    const tables = this.tables.map((table) => {
      const uses = table.input.schema.uses ?? [];
      const resolver = table.sources
        ? createFormulaTableResolver({
            bindings: crossTables.bind(table.id, table.sources),
            uses,
            nonce: crossTables.nonce,
          })
        : undefined;
      const plan = planTable(
        table.id,
        table.input,
        this.textOverflow,
        this.view?.rightToLeft,
        this.name,
        hyperlinkBudget,
        this.formulaValues,
        this.timeZone,
        resolver,
        mode,
      );
      crossTables.register(this.name, table.id, plan);
      return plan;
    });
    const blocks = this.blocks.map((block) => ({ ...block }));
    const laidOut = layoutSheet({ layout: this.layout, tables, blocks });
    assertSheetFitsExcel(this.name, [...laidOut.tables, ...laidOut.blocks]);

    return {
      name: this.name,
      layout: this.layout,
      view: this.view,
      protection: this.protection,
      ...(this.state ? { state: this.state } : {}),
      ...(this.print ? { print: this.print } : {}),
      tables,
      ...(blocks.length > 0 ? { blocks } : {}),
      ...(this.charts.length > 0 ? { charts: [...this.charts] } : {}),
      ...(this.pivots.length > 0 ? { pivots: [...this.pivots] } : {}),
    };
  }
}

export class BufferedWorkbookBuilder {
  private readonly sheets: BufferedSheetBuilder[] = [];
  private protection: ReturnType<typeof resolveWorkbookProtection> | undefined;
  private readonly textOverflow: TextOverflowPolicy | undefined;
  private readonly formulaValues: WorkbookFormulaValues | undefined;
  private readonly timeZone: TimeZone | undefined;
  private readonly properties: WorkbookProperties | undefined;
  private readonly features: BufferedFeatures;

  static create(options?: {
    protection?: WorkbookProtectionInput;
    textOverflow?: TextOverflowPolicy;
    formulaValues?: WorkbookFormulaValues;
    timeZone?: TimeZone;
    properties?: WorkbookProperties;
    features?: BufferedFeatures;
  }) {
    return new BufferedWorkbookBuilder(options);
  }

  constructor(options?: {
    protection?: WorkbookProtectionInput;
    textOverflow?: TextOverflowPolicy;
    formulaValues?: WorkbookFormulaValues;
    timeZone?: TimeZone;
    properties?: WorkbookProperties;
    features?: BufferedFeatures;
  }) {
    this.protection = resolveWorkbookProtection(options?.protection);
    this.textOverflow = options?.textOverflow;
    this.formulaValues = options?.formulaValues;
    // Validates the zone name now, not when the first table is planned.
    createWallClock(options?.timeZone);
    this.timeZone = options?.timeZone;
    assertWorkbookProperties(options?.properties);
    this.properties = options?.properties;
    this.features = options?.features ?? {};
  }

  sheet(name: string) {
    const builder = new BufferedSheetBuilder(
      name,
      this.textOverflow,
      this.formulaValues,
      this.timeZone,
      this.features,
    );
    this.sheets.push(builder);
    return builder;
  }

  buildPlan(): BufferedWorkbookPlan {
    return this.plan(false);
  }

  private plan(forExport: boolean): BufferedWorkbookPlan {
    const mode = !forExport
      ? "inspect"
      : this.sheets.every((sheet) => sheet.canWriteFlatBody())
        ? "flat-export"
        : "export";
    const crossTables = new BufferedCrossTables();
    for (const sheet of this.sheets) crossTables.addSheet(sheet.sheetName);
    const built = this.sheets.map((sheet) => ({
      name: sheet.sheetName,
      place: sheet.place,
      plan: sheet.build(crossTables, mode),
    }));
    const sheets = orderSheetTabs(built).map((sheet) => sheet.plan);
    const blocksReadTables = sheets.some((sheet) => sheet.blocks?.length)
      ? prepareBufferedBlocks(sheets, crossTables, this.formulaValues)
      : false;
    const readsTables =
      blocksReadTables || sheets.some((sheet) => sheet.tables.some((table) => table.crossTables));
    const excelTables: BufferedExcelTablePart[] = [];
    const tableNames = createExcelTableNameRegistry();

    sheets.forEach((sheet, sheetIndex) => {
      sheet.tables.forEach((table) => {
        if (!table.excelTable) return;
        tableNames.claim(table.excelTable.name, sheet.name);
        excelTables.push({
          sheetIndex,
          tableId: table.id,
          relId: `rIdTable${excelTables.length + 1}`,
          xml: "",
        });
      });
    });

    return {
      sheets,
      excelTables,
      protection: this.protection,
      textOverflow: this.textOverflow,
      ...(this.properties ? { properties: this.properties } : {}),
      features: this.features,
      ...(readsTables
        ? { crossTables: { nonce: crossTables.nonce, tables: crossTables.placed } }
        : {}),
    };
  }

  buildXlsx() {
    return buildBufferedWorkbookXlsx(this.plan(true));
  }

  buildXlsxAsync() {
    return buildBufferedWorkbookXlsxAsync(this.plan(true));
  }
}
