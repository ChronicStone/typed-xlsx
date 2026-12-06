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
import { resolveSheetSetup, type SheetSetupInput } from "./internal/sheet-setup";
import type { SheetPrintOptions, SheetVisibility } from "../print/types";
import { applyColumnSelection } from "./internal/selection";
import { clipColumnHeaders } from "./internal/text-overflow";
import { computeSummaries } from "./internal/summaries";
import { resolveAutoFilter } from "./internal/auto-filter";
import { layoutTables } from "./internal/layout";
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
): WorksheetHyperlink[] {
  const hyperlinks: WorksheetHyperlink[] = [];
  for (const row of planner.rows) {
    row.cells.forEach((cell, columnIndex) => {
      const hyperlink = cell.hyperlink;
      if (!hyperlink) return;
      if (routeHyperlink(budget, hyperlink, sheetName, cell.columnId) === "link") {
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
  return planner.rows.flatMap((row) =>
    row.cells.flatMap((cell, columnIndex) =>
      cell.image
        ? [
            {
              row: row.physicalRowIndex + 1,
              column: columnIndex,
              data: cell.image.data,
              mediaType: cell.image.mediaType,
              alt: cell.image.alt,
              size: cell.image.size,
              padding: cell.image.padding,
            },
          ]
        : [],
    ),
  );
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
  const planner = planRows(
    {
      kind: table.schema.kind,
      columns: resolvedColumns,
      context,
      excelTableName,
      textOverflow,
      paddingWidths: cellPadding.widths,
      storeFormulaValues,
      ...(grouped ? { rowGroups: grouped.layout } : {}),
    },
    rows,
  );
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
    });

    return {
      id,
      context,
      rowCount: table.rows.length,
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
        rowEnd: planner.rows.length,
        columnOffset: 0,
        mode: table.schema.kind,
        visualDefaults: defaults,
      }),
      dataValidations: buildWorksheetDataValidations({
        columns: resolvedColumns,
        rowStart: 1,
        rowEnd: planner.rows.length,
        columnOffset: 0,
        mode: table.schema.kind,
      }),
      autoFilter: false,
      excelTable,
    };
  }

  const reportTable = table;
  const title = resolveLazyRichText(reportTable.title, { ctx: context as never });
  const summaries = computeSummaries(resolvedColumns, rows, context);
  return {
    id,
    title,
    context,
    render: reportTable.render,
    rowCount: table.rows.length,
    planner,
    defaults,
    cellPadding,
    theme: table.theme ?? table.schema.theme,
    summaries,
    storeFormulaValues,
    hyperlinks: collectPlannerHyperlinks(planner, hyperlinkBudget, sheetName),
    images: collectPlannerImages(planner),
    notes: collectPlannerNotes(planner),
    conditionalFormatting: buildWorksheetConditionalFormatting({
      columns: resolvedColumns,
      rowStart: 1,
      rowEnd: planner.rows.length,
      rowRanges,
      columnOffset: 0,
      mode: table.schema.kind,
      visualDefaults: defaults,
    }),
    dataValidations: buildWorksheetDataValidations({
      columns: resolvedColumns,
      rowStart: 1,
      rowEnd: planner.rows.length,
      rowRanges,
      columnOffset: 0,
      mode: table.schema.kind,
    }),
    autoFilter: resolveAutoFilter({
      autoFilter: reportTable.autoFilter,
      merges: planner.merges,
      tableId: id,
      mode: "buffered",
    }),
    ...(reportTable.groupSubRows
      ? { subRowGroups: resolveSubRowGroups(reportTable.groupSubRows) }
      : {}),
    ...(grouped ? { rowGroups: grouped.levels } : {}),
  };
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

class BufferedSheetBuilder {
  private readonly tables: Array<{ id: string; input: BufferedTableInput<any, string, any> }> = [];
  private readonly charts: ChartPlan[] = [];
  private readonly pivots: PivotPlan[] = [];
  private layout: SheetLayoutOptions | undefined;
  private view: SheetViewOptions | undefined;
  private protection: ReturnType<typeof resolveProtection> | undefined;
  private state: SheetVisibility | undefined;
  private print: SheetPrintOptions | undefined;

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
    return this;
  }

  table<T extends object, TColumnId extends string, TSchemaContext extends SchemaContext>(
    id: string,
    input: BufferedTableInput<T, TColumnId, TSchemaContext>,
  ) {
    this.tables.push({ id, input });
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

  build(): BufferedSheetPlan {
    const hyperlinkBudget = createSheetHyperlinkBudget();
    const tables = this.tables.map((table) =>
      planTable(
        table.id,
        table.input,
        this.textOverflow,
        this.view?.rightToLeft,
        this.name,
        hyperlinkBudget,
        this.formulaValues,
        this.timeZone,
      ),
    );
    assertSheetFitsExcel(this.name, layoutTables({ layout: this.layout, tables }));

    return {
      name: this.name,
      layout: this.layout,
      view: this.view,
      protection: this.protection,
      ...(this.state ? { state: this.state } : {}),
      ...(this.print ? { print: this.print } : {}),
      tables,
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
    const sheets = this.sheets.map((sheet) => sheet.build());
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
    };
  }

  buildXlsx() {
    return buildBufferedWorkbookXlsx(this.buildPlan());
  }

  buildXlsxAsync() {
    return buildBufferedWorkbookXlsxAsync(this.buildPlan());
  }
}
