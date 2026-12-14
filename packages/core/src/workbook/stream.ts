import {
  collectFutureFunctionNames,
  collectingFutureFunctionNames,
  futureFunctionDefinedNames,
} from "../ooxml/future-functions";
import type { ZipEntrySource } from "../archive/zip";
import { CompressedSheetSpool } from "./internal/compressed-spool";
import {
  assertWorkbookProperties,
  serializeDocumentProperties,
  type WorkbookProperties,
} from "../ooxml/doc-props";
import { applyColumnTimeZones, createWallClock, type TimeZone } from "../time-zone";
import { resolveRelativeRefs } from "../ooxml/relative-refs";
import {
  createFormulaRangeStats,
  stepFormulaRangeStats,
  type FormulaRangeStats,
} from "../formula/evaluate";
import { storesFormulaValues, type WorkbookFormulaValues } from "./internal/formula-values";
import { createPlannerStats, createSummaryBindings, resolveColumns } from "../planner/rows";
import { staticColumnNumFmt } from "../planner/metrics";
import { buildWorksheetConditionalFormatting } from "../styles/conditional-runtime";
import { buildWorksheetDataValidations } from "../validation/runtime";
import { writeSharedStringsXmlChunks, createSharedStringsCollector } from "../ooxml/shared-strings";
import { writeXlsxPackageToSink } from "../ooxml/package";
import { writeChartXml } from "../ooxml/chart";
import type { ChartPlan, ChartSpec } from "../chart/types";
import { resolveStreamWorkbookObjects, type StreamPivotPlan } from "./internal/charts";
import {
  blockReducerError,
  blockValues,
  planBlock,
  type BlockPlan,
  type BlockValueSlot,
} from "../block/plan";
import {
  blockFormulaTables,
  blockTableName,
  describeBlockTable,
  type BlockReducer,
} from "../block/refs";
import type { BlockSpec } from "../block/types";
import { prepareSheetBlocks, renderSheetBlocks } from "../block/render";
import { createPivotChartSource } from "../chart/table";
import { PivotAccumulator } from "../pivot/engine";
import type { PivotSpec } from "../pivot/types";
import { streamPivotSourceOf } from "../pivot/stream-source";
import {
  createPivotDefinition,
  mergePivotExtras,
  pivotValueOf,
  type WorksheetExtras,
} from "./internal/pivots";
import { PIVOT_TABLE_RELATIONSHIP, writePivotTableRelationshipsXml } from "../ooxml/pivot";
import { writeWorkbookXml, type WorkbookSheetEntry } from "../ooxml/workbook";
import {
  COMMENTS_END,
  createNoteAuthors,
  createVmlShapeBlocks,
  firstVmlShapeId,
  VML_DRAWING_END,
  writeComment,
  writeCommentsStart,
  writeNoteRelationships,
  writeVmlDrawingStart,
  writeVmlNoteShape,
  writeWorksheetLegacyDrawing,
  type NoteAuthors,
  type VmlShapeBlocks,
  type WorksheetNote,
} from "../ooxml/comments";
import type { HeaderNoteInput } from "../notes/types";
import { positionHeaderNotes } from "./internal/notes";
import { createLookupListRegistry, LOOKUP_LIST_SHEET_NAME } from "../validation/lookup-lists";
import {
  writeWorksheetPrintSetup,
  writeWorksheetProperties,
  writeWorksheetRowBreaks,
} from "../ooxml/print";
import {
  resolveRowGroupLevels,
  rowGroupOutlineDepth,
  rowGroupSubtotalIndexes,
  type ResolvedRowGroupLevel,
} from "../row-groups/plan";
import { StreamRowGrouper } from "../row-groups/stream";
import { RowGroupStyles } from "../row-groups/write";
import type { AnyRowGroupLevel } from "../row-groups/types";
import { normalizeSummaryInput } from "../summary/builder";
import type { SheetPrintOptions, SheetVisibility } from "../print/types";
import {
  buildPrintAreaDefinedName,
  buildPrintTitlesDefinedName,
  printTargets,
  resolvePrintRowBreaks,
  resolveSheetSetup,
  type SheetSetupInput,
  type WorkbookDefinedName,
  type SheetPlace,
} from "./internal/sheet-setup";
import {
  writeExcelTableXml,
  writeWorksheetRelationshipsXml,
  writeWorksheetTableParts,
  type WorksheetTablePart,
} from "../ooxml/table";
import { xmlDocument, xmlSelfClosing } from "../ooxml/xml";
import { appendExpandedRowXml, expandCommittedRow, updateColumnWidthStats } from "../stream/rows";
import {
  compileTable,
  encodeUtf8,
  initCompiledWidthState,
  tryEvaluateSingleRow,
  writeCompiledSingleRow,
  XmlChunkWriter,
  type CompiledTable,
} from "../planner/compiled";
import {
  numericTextRanges,
  trackNumericText,
  writeWorksheetIgnoredErrors,
} from "../ooxml/ignored-errors";
import type {
  PrimitiveCellValue,
  SchemaContext,
  SchemaDefinition,
  SchemaTextContext,
} from "../schema/builder";
import { resolveLazyRichText, type LazyRichText } from "../text";
import type {
  AnyStreamTableInput,
  PlannedSummaryCell,
  ResolvedSheetProtectionOptions,
  SheetLayoutOptions,
  SheetViewOptions,
  StreamSheetSpool,
  StreamSpoolFactory,
  StreamTableCommit,
  StreamExcelTableInput,
  StreamWorkbookSink,
  TableSelection,
  WorkbookProtectionInput,
} from "./types";
import { resolveWorkbookProtection, serializeExcelTotalsRowFormula } from "./types";
import { applyColumnSelection } from "./internal/selection";
import type { SummaryResolvedValue } from "../summary/runtime";
import type { SharedStringsCollector } from "../ooxml/shared-strings";
import type { PlannedMergeRange } from "../planner/rows";
import {
  createWorksheetRowNode,
  parseWorksheetRowOutline,
  resolveSubRowGroups,
  writeWorksheetFormatProperties,
  type SubRowGroups,
  type WorksheetRowOutline,
  partitionWorksheetHyperlinks,
  writeWorksheetAutoFilter,
  writeWorksheetColumns,
  writeWorksheetConditionalFormatting,
  writeWorksheetConditionalFormattingExtension,
  writeWorksheetDataValidations,
  writeWorksheetHyperlinks,
  writeWorksheetMerges,
  writeWorksheetProtection,
  writeWorksheetViews,
} from "../ooxml/worksheet-parts";
import { StylesCollector } from "../styles/collector";
import { TableBodyStyles } from "../styles/body";
import {
  withTableDefaultGroupHeaderFillerStyle,
  withTableDefaultGroupHeaderStyle,
  withTableDefaultHeaderStyle,
  withTableDefaultTitleStyle,
  withTableDefaultSummaryStyle,
  resolveTableStyleDefaultsWithTheme,
  resolveTableCellPadding,
  withTableCellPadding,
  summaryPaddingValue,
} from "../styles/defaults";
import {
  serializeCell,
  serializeInlineStringCell,
  serializeRichTextCell,
  toCellRef,
} from "../ooxml/cells";
import { isRichText, type RichText } from "../rich-text";
import { fitCellText, type TextOverflowPolicy } from "./internal/limits";
import {
  createSheetHyperlinkBudget,
  hyperlinkFormulaCell,
  routeHyperlink,
  type SheetHyperlinkBudget,
} from "./internal/hyperlinks";
import { clipColumnHeaders } from "./internal/text-overflow";
import type { CellStyle } from "../styles/types";
import { buildWorksheetNames } from "../ooxml/sheet-names";
import { groupSummaryRows } from "./internal/summaries";
import { resolveAutoFilter, widenColumnsForFilterButtons } from "./internal/auto-filter";
import {
  buildPlannedSummaries,
  lazySummaryRow,
  measureTrailerCellWidth,
  resolveSummaryValue,
  widenColumnForTrailer,
} from "./internal/summaries";
import {
  checkTableBindingNames,
  collectTableNeeds,
  createCrossTableNonce,
  createFormulaTableResolver,
  FoldedTableData,
  locateTables,
  orderSheetTabs,
  resolveCrossTableXml,
  createCrossTableFormulaResolver,
  type BoundTable,
  type BoundTableData,
  type FormulaTableResolver,
} from "./internal/cross-table";
import { tableSourceOf } from "./internal/table-source";
import { getTableFormulaExpr } from "../planner/cells";
import { formulaCellResult, isFormulaCell as isPlannedFormulaCell } from "../cell-data";
import { resolveExcelTableOptions } from "./internal/excel-table";
import {
  assertSubRowGroupsOwnTheirRows,
  layoutSheet,
  positionTableMerges,
  resolveSheetViewFreezePane,
  tableBodyRowCount,
  type PositionedBlock,
  type PositionedTable,
} from "./internal/layout";
import {
  assertColumnCount,
  assertRowCount,
  assertSheetFitsExcel,
  assertUniqueColumnIds,
  createExcelTableNameRegistry,
} from "./internal/limits";
import { resolveExcelTableName } from "./internal/excel-table";
import { buildReportChrome, shiftFormulaCellsInWorksheetXml } from "./internal/report-chrome";
import {
  createExcelTotalsRowStats,
  excelTotalsRowCellStyle,
  finalizeExcelTotalsRowStats,
  stepExcelTotalsRowCell,
  type ExcelTotalsRowStats,
} from "./internal/totals-row";
import {
  buildWorksheetSparklineGroups,
  worksheetSparklineNamespaceAttributes,
  writeWorksheetSparklines,
} from "../sparkline/runtime";
import type { ResolvedSparklineDefinition } from "../sparkline/types";
import {
  createWorksheetDrawingPart,
  createWorksheetMediaRegistry,
  writeWorksheetDrawing,
  writeWorksheetDrawingRelationship,
  type WorksheetDrawingPart,
} from "../ooxml/drawing";
import {
  FEATURE_PROPERTY_BAG_PATH,
  writeFeaturePropertyBagXml,
} from "../ooxml/feature-property-bag";
import type { ImageMediaType } from "../image/types";
import { formulaCell, type CellData } from "../cell-data";
import {
  fromWorksheetCol,
  materializeSummaryConditionalFormatting,
  toWorksheetCol,
  shiftWorksheetRef,
  shiftWorksheetRange,
  upsertWorksheetCells,
  sortWorksheetCells,
} from "./internal/sheet-geometry";

function normalizeColumnSummary(
  summary: ReturnType<typeof resolveColumns<any>>[number]["summary"],
) {
  return Array.isArray(summary) ? summary : undefined;
}

/** `title` and `render` passed to an Excel table from JavaScript, where the types don't stop them. */
type UncheckedExcelTableChrome = {
  title?: string | RichText;
  render?: import("./types").ReportTableRenderOptions;
};

interface StreamTableState<
  T extends object,
  TColumnId extends string,
  TSchemaContext extends SchemaContext,
> {
  tableId: string;
  /** Theme of the table, which its pivots follow unless they name a style or a theme. */
  theme?: import("../styles/theme").SpreadsheetTheme;
  title?: string | RichText;
  context?: TSchemaContext;
  render?: import("./types").ReportTableRenderOptions;
  schema: SchemaDefinition<T, any, any, any, TSchemaContext, any, any, any>;
  selection?: TableSelection<TColumnId>;
  columns: ReturnType<typeof resolveColumns<T>>;
  stats: ReturnType<typeof createPlannerStats>;
  summaryBindings: ReturnType<typeof createSummaryBindings<T>>;
  defaults?: import("./types").TableStyleDefaults;
  /** Extra auto width, by column id, that cell padding takes. */
  paddingWidths: Map<string, number>;
  committedLogicalRows: number;
  committedPhysicalRows: number;
  /** Set when the table has a summary formula, which may need each record's rows. */
  logicalRows?: LogicalRowStarts;
  merges: PlannedMergeRange[];
  hyperlinks: import("./types").WorksheetHyperlink[];
  images: import("./types").WorksheetImage[];
  spool: StreamSheetSpool;
  autoFilter: boolean;
  excelTable?: import("./types").ResolvedExcelTableOptions;
  totalsRowStatsByColumnId: Map<string, ExcelTotalsRowStats>;
  /** Formula cells store their computed value. */
  storeFormulaValues: boolean;
  /** Body cells of each column a summary formula reads, folded, when summary values are stored. */
  summaryRangeStatsByColumnId: Map<string, FormulaRangeStats>;
  subRowGroups?: SubRowGroups;
  /** The `groupBy` levels of a grouped table. */
  rowGroups?: ResolvedRowGroupLevel[];
}

interface StreamTableFinalization {
  tableId: string;
  theme?: import("../styles/theme").SpreadsheetTheme;
  kind: "report" | "excel-table";
  /** The tables this table's formulas read (`.uses()`). */
  crossTables?: FormulaTableResolver;
  /** Key of this table in the placeholders of the tables that read it. */
  boundKey?: number;
  /** Fills the placeholders of this table's formulas; set when the workbook is written. */
  resolveTables?: (formula: string, limit?: "validation") => string;
  title?: string | RichText;
  render?: import("./types").ReportTableRenderOptions;
  titleStyleIndex?: number;
  groupHeaderStyleIndex?: number;
  groupHeaderFillerStyleIndex?: number;
  columns: Array<{
    id: string;
    headerLabel: string;
    groupPath: Array<{ id: string; headerLabel: string }>;
    scopeIds: string[];
    headerNote?: HeaderNoteInput;
    sparkline?: ResolvedSparklineDefinition;
    style?: CellStyle;
    /** The number format every cell of the column shares, for charts. */
    numFmt?: string;
    totalsStyleIndex?: number;
    width: number;
    hidden?: boolean;
    summary: ReturnType<typeof normalizeColumnSummary>;
  }>;
  committedLogicalRows: number;
  committedPhysicalRows: number;
  logicalRows?: LogicalRowStarts;
  /** Set when summary formulas store their value: each summarized column's cells, folded. */
  summaryRangeStatsByColumnId: Map<string, FormulaRangeStats>;
  merges: PlannedMergeRange[];
  summaries: PlannedSummaryCell[];
  hyperlinks: import("./types").WorksheetHyperlink[];
  images: import("./types").WorksheetImage[];
  defaults?: import("./types").TableStyleDefaults;
  headerStyleIndexes: number[];
  summaryStyleIndexes: Array<number | undefined>;
  spool: StreamSheetSpool;
  bodyFutureFunctions: ReadonlySet<string>;
  view?: SheetViewOptions;
  autoFilter: boolean;
  excelTable?: import("./types").ResolvedExcelTableOptions;
  subRowGroups?: SubRowGroups;
  rowGroups?: ResolvedRowGroupLevel[];
  /** Body rows (1-based) holding records, between a grouped table's label and subtotal rows. */
  recordRowRanges?: ReadonlyArray<readonly [number, number]>;
  /** Body rows (0-based) the groups start printed pages at. */
  rowGroupPageBreaks?: readonly number[];
  /** Conditional formats of subtotal cells, at their row from the table's top and column. */
  rowGroupConditionalFormatting?: StreamRowGrouper<any>["conditionalFormatting"];
  /** Body-cell notes, one JSON line each, when the table has any. */
  noteSpool?: StreamSheetSpool;
  noteCount: number;
  totalsRowValuesByColumnId: Map<string, PrimitiveCellValue>;
  conditionalFormatting: import("../styles/conditional-runtime").WorksheetConditionalFormattingBlock[];
  dataValidations: import("../validation/runtime").WorksheetDataValidation[];
  planner: {
    columns: Array<{
      id: string;
      groupPath: Array<{ id: string; headerLabel: string }>;
      hidden?: boolean;
    }>;
    merges: PlannedMergeRange[];
    rows: { length: number };
    stats: {
      columnWidths: Map<string, number>;
      numericTextColumns: Set<string>;
    };
  };
}

/**
 * First body row of each committed record, for row-aware summary formulas. While every record
 * fills one row, record `i` starts at row `i` and nothing is stored. The first record that spans
 * sub-rows switches to one 32-bit start per record. A grouped table has label and subtotal rows
 * between records, so it stores each record's start and height from the first record.
 */
class LogicalRowStarts {
  private starts: Uint32Array | undefined;
  private heights: Uint32Array | undefined;

  constructor(private readonly gapped = false) {}

  record(logicalRowIndex: number, startRow: number, height: number) {
    if (!this.starts) {
      if (height === 1 && !this.gapped) return;
      this.starts = new Uint32Array(Math.max(1024, 2 ** Math.ceil(Math.log2(logicalRowIndex + 1))));
      for (let index = 0; index < logicalRowIndex; index += 1) this.starts[index] = index;
      if (this.gapped) this.heights = new Uint32Array(this.starts.length);
    }
    if (logicalRowIndex >= this.starts.length) {
      const grown = new Uint32Array(this.starts.length * 2);
      grown.set(this.starts);
      this.starts = grown;
      if (this.heights) {
        const heights = new Uint32Array(grown.length);
        heights.set(this.heights);
        this.heights = heights;
      }
    }
    this.starts[logicalRowIndex] = startRow;
    if (this.heights) this.heights[logicalRowIndex] = height;
  }

  private range(index: number, logicalRowCount: number, physicalRowCount: number) {
    const starts = this.starts;
    const start = starts ? starts[index]! : index;
    const end = this.heights
      ? start + this.heights[index]!
      : index + 1 < logicalRowCount
        ? starts
          ? starts[index + 1]!
          : index + 1
        : physicalRowCount;
    return { start, end };
  }

  /** Each record's sheet rows, for a body that starts at `firstRow`. */
  toRanges(firstRow: number, logicalRowCount: number, physicalRowCount: number) {
    return Array.from({ length: logicalRowCount }, (_, index) => {
      const { start, end } = this.range(index, logicalRowCount, physicalRowCount);
      return { startRow: firstRow + start, endRow: firstRow + end - 1 };
    });
  }

  /** Body rows (0-based) of records `first` to `last` of a grouped table. */
  between(first: number, last: number) {
    return Array.from({ length: last - first + 1 }, (_, offset) => {
      const { start, end } = this.range(first + offset, Infinity, 0);
      return { startRow: start, endRow: end - 1 };
    });
  }
}

interface StreamWorksheetPart {
  path: string;
  source: ZipEntrySource;
}

interface StreamWorkbookProtection {
  lockStructure?: boolean;
  lockWindows?: boolean;
  workbookPassword?: string;
}

interface StreamSheetFinalization {
  layout?: SheetLayoutOptions;
  name: string;
  tables: StreamTableFinalization[];
  blocks: BlockPlan[];
  charts: ChartPlan[];
  pivots: StreamPivotPlan[];
  protection?: ResolvedSheetProtectionOptions;
  view?: SheetViewOptions;
  state?: SheetVisibility;
  print?: SheetPrintOptions;
  /** Name of the sheet this one's tab comes before. */
  place?: SheetPlace;
}

function buildPositionedConditionalFormatting(
  positionedTables: PositionedTable<StreamTableFinalization>[],
) {
  return positionedTables.flatMap((positioned) => [
    ...positionedTableConditionalFormatting(positioned),
    // Subtotal cells' own conditional formats, at their place on the sheet.
    ...(positioned.table.rowGroupConditionalFormatting ?? []).flatMap((entry) =>
      materializeSummaryConditionalFormatting(
        entry.blocks,
        toCellRef(positioned.rowOffset + entry.row, positioned.columnOffset + entry.column),
      ),
    ),
  ]);
}

function positionedTableConditionalFormatting(
  positioned: PositionedTable<StreamTableFinalization>,
) {
  {
    return positioned.table.conditionalFormatting.map((block) => {
      const ref = shiftWorksheetRange(
        block.ref,
        positioned.rowOffset + getStreamReportChrome(positioned.table).bodyRowOffset - 1,
        positioned.columnOffset,
      );
      return {
        ...block,
        ref,
        rules: block.rules.map((rule) => ({
          ...rule,
          formula: resolveRelativeRefs(rule.formula, ref, positioned.columnOffset),
        })),
      };
    });
  }
}

/**
 * Registers every conditional formatting style of a sheet, summary rows included. `styles.xml`
 * is written before rows stream, so a style first seen while streaming would have no entry.
 */
function registerConditionalFormattingDifferentialStyles(
  positionedTables: PositionedTable<StreamTableFinalization>[],
  blocks: ReturnType<typeof buildPositionedConditionalFormatting>,
  styles: StylesCollector,
) {
  const summaryBlocks = positionedTables.flatMap((positioned) =>
    positioned.table.summaries.flatMap((summary) => summary.conditionalFormatting ?? []),
  );
  [...blocks, ...summaryBlocks].forEach((block) => {
    block.rules.forEach((rule) => {
      styles.addDifferentialStyle(rule.style);
    });
  });
}

const ROW_CHUNK_CHARACTERS = 64 * 1024;
const COMPRESSED_CHUNK_CHARACTERS = 512 * 1024;

function encodeRowChunk(value: string) {
  return encodeUtf8(value);
}

function applySelection<T extends object, TColumnId extends string>(
  columns: ReturnType<typeof resolveColumns<T>>,
  selection?: TableSelection<TColumnId>,
) {
  return applyColumnSelection(columns, selection);
}

/** The workbook's cross-table state: placeholder nonce and keys, and every table by sheet and id. */
interface StreamCrossTables {
  nonce: string;
  nextKey: () => number;
  tables: Map<string, StreamTableBuilder<any, string, any>[]>;
}

class StreamTableBuilder<
  T extends object,
  TColumnId extends string,
  TSchemaContext extends SchemaContext,
> {
  private readonly state: StreamTableState<T, TColumnId, TSchemaContext>;
  private readonly bodyStyles: TableBodyStyles;
  private readonly bodyHasFormulas: boolean;
  private readonly bodyFutureFunctions = new Set<string>();
  private compiledTable?: CompiledTable<T>;
  private get compiled() {
    const state = this.state;
    return (this.compiledTable ??= compileTable({
      columns: state.columns,
      formulaMode: state.schema.kind,
      excelTableName: state.excelTable?.name,
      ctx: state.context,
      paddingWidths: state.paddingWidths,
      tables: this.crossTables,
    }));
  }
  private readonly compiledWidths: Float64Array;
  private readonly compiledWidthCapped: Uint8Array;
  private readonly compiledNumericText: Uint8Array;
  private readonly xmlWriter: XmlChunkWriter;
  private readonly totalsRowStatsByColIndex: Array<ExcelTotalsRowStats | undefined>;
  private readonly summaryRangeStatsByColIndex: Array<FormulaRangeStats | undefined>;
  private readonly hasTotalsRowStats: boolean;
  private readonly hasSummaryRangeStats: boolean;
  private readonly pivots: PivotAccumulator[] = [];
  private sealed = false;
  /** Set when a commit failed after rows reached the spool: the table cannot be written any more. */
  private failure: { error: unknown } | undefined;
  /** Spool writes of committed batches, chained so batches land in call order. */
  private writes: Promise<void> = Promise.resolve();
  private sheetName = "";
  /** Shared by the sheet's tables: the sheet's `<hyperlink>` records so far. */
  private hyperlinkBudget: SheetHyperlinkBudget = createSheetHyperlinkBudget();
  private headerRows: number | undefined;
  private noteSpool: StreamSheetSpool | undefined;
  private readonly fontOfStyle = (styleIndex: number | undefined) =>
    this.styles.fontOfStyle(styleIndex);
  private noteCount = 0;
  private readonly notes:
    | { authors: NoteAuthors; createSpool: () => Promise<StreamSheetSpool> }
    | undefined;
  /** The tables this table's formulas read, bound with the `tables` option. */
  private readonly crossTables: FormulaTableResolver | undefined = undefined;
  private readonly readsFrom: StreamTableBuilder<any, string, any>[] = [];
  /** Set when another table reads this one: what its formulas keep of this table's rows. */
  private bound: { table: BoundTable; data: FoldedTableData } | undefined;
  /** The table that read this one and started committing: no row may be added after that. */
  private readBy: string | undefined;
  /**
   * Writes the calculated column formulas of an Excel table that reads other tables again, once
   * they are complete: the formula of a column over an empty report table is a constant.
   */
  private readonly resolveExcelTableAgain:
    | (() => ReturnType<typeof resolveExcelTableOptions>)
    | undefined;

  /**
   * Registers what a block's KPIs read of this table. Streamed rows are not kept, so the block must
   * be declared before the first commit.
   */
  prepareBlockRead(
    blockId: string,
    needs: { stats: Set<number>; lookups: Set<string>; criteria: Set<string> } | undefined,
  ) {
    this.assertNoRowsForBlock(blockId);
    if (needs) this.bound!.data.register(needs);
  }

  /** Reducers of blocks over this table, stepped with each committed batch, after the summaries. */
  private readonly blockReducers: Array<{
    blockId: string;
    slot: BlockValueSlot;
    label: string;
    reducer: BlockReducer;
    runtime: { accumulator: unknown };
  }> = [];

  /**
   * Starts a block's `reduce` over this table: it steps each record committed from now on, so the
   * block must be declared before the first commit, as for a formula.
   */
  attachBlockReducer(
    blockId: string,
    slot: BlockValueSlot,
    label: string,
    reducer: BlockReducer,
    accumulator: unknown,
  ) {
    this.assertNoRowsForBlock(blockId);
    const runtime = { accumulator };
    this.blockReducers.push({ blockId, slot, label, reducer, runtime });
    return runtime;
  }

  assertNoRowsForBlock(blockId: string) {
    if (this.state.committedLogicalRows > 0) {
      throw new Error(
        `Block "${blockId}": declare it before committing rows to "${this.state.tableId}". Streamed rows are not kept, so a KPI can only total the rows committed after it.`,
      );
    }
  }

  attachPivot(id: string, spec: PivotSpec) {
    if (this.state.rowGroups) {
      throw new Error(
        `Pivot "${id}": table "${this.state.tableId}" groups its rows (groupBy), and its label and subtotal rows are not records a pivot can read.`,
      );
    }
    if (this.state.committedLogicalRows > 0) {
      throw new Error(
        `Pivot "${id}": declare it before committing rows to "${this.state.tableId}", since streamed rows are not kept.`,
      );
    }
    const accumulator = new PivotAccumulator(
      createPivotDefinition(
        id,
        spec,
        this.state.columns.map((column) => ({
          id: column.id,
          headerLabel: column.headerLabel,
          format: staticColumnNumFmt(column) ?? undefined,
        })),
        this.state.theme,
      ),
    );
    this.pivots.push(accumulator);
    return accumulator;
  }

  constructor(
    tableId: string,
    schema: SchemaDefinition<T, any, any, any, TSchemaContext, any, any, any>,
    spool: StreamSheetSpool,
    private readonly sharedStrings: SharedStringsCollector,
    private readonly styles: StylesCollector,
    private readonly textOverflow: TextOverflowPolicy | undefined,
    context?: TSchemaContext,
    selection?: TableSelection<TColumnId>,
    options?: {
      autoFilter?: boolean;
      defaults?: import("./types").TableStyleDefaults;
      theme?: import("../styles/theme").SpreadsheetTheme;
      reportAutoFilter?: boolean;
      title?: LazyRichText<SchemaTextContext<TSchemaContext>>;
      render?: import("./types").ReportTableRenderOptions;
      name?: string;
      style?: import("./types").ExcelTableStyle;
      totalsRow?: boolean;
      groupSubRows?: boolean | { collapsed?: boolean };
      groupBy?: readonly AnyRowGroupLevel[];
      notes?: { authors: NoteAuthors; createSpool: () => Promise<StreamSheetSpool> };
      /** The table sits on a right-to-left sheet. */
      rightToLeft?: boolean;
      formulaValues?: WorkbookFormulaValues;
      /** The workbook's zone for Date values. */
      timeZone?: TimeZone;
      /** The tables the schema reads, bound with the `tables` option. */
      tables?: {
        sources: ReadonlyMap<string, StreamTableBuilder<any, string, any>>;
        nonce: string;
        nextKey: () => number;
      };
    },
  ) {
    this.notes = options?.notes;
    const selected = applyColumnTimeZones(
      applySelection(resolveColumns(schema, context, selection), selection),
      options?.timeZone,
    );
    assertUniqueColumnIds(tableId, selected);
    const columns =
      (schema as SchemaDefinition<T, any, any, any, any, any, any, any>).kind === "excel-table"
        ? selected
        : clipColumnHeaders(selected, textOverflow);
    const title = resolveLazyRichText(options?.title, { ctx: context as TSchemaContext });
    const defaults = resolveTableStyleDefaultsWithTheme({
      schemaTheme: schema.theme,
      tableTheme: options?.theme,
      defaults: options?.defaults,
      rightToLeft: options?.rightToLeft,
    });
    const cellPadding = resolveTableCellPadding(defaults, columns, context);
    // The tables this one reads, and what its stored values keep of each: every column's totals,
    // and the lookups and conditional totals of its formula columns. Registered before the
    // tables it reads take rows; checked against their state once this table is set up.
    const tableReads = new Map<
      StreamTableBuilder<any, string, any>,
      ReturnType<typeof collectTableNeeds> extends Map<any, infer N> ? N | undefined : never
    >();
    if (options?.tables) {
      const uses = schema.uses ?? [];
      const bindings = new Map(
        [...options.tables.sources].map(([name, source]) => [
          name,
          source.asBoundTable(options.tables!.nextKey),
        ]),
      );
      this.crossTables = createFormulaTableResolver({
        bindings,
        uses,
        nonce: options.tables.nonce,
      });
      const needs = collectTableNeeds(
        columns.flatMap((column) =>
          column.formula ? [getTableFormulaExpr(columns, column, column.formula, context)] : [],
        ),
        bindings,
        uses,
      );
      for (const source of new Set(options.tables.sources.values())) {
        tableReads.set(source, needs.get(source.asBoundTable(options.tables.nextKey)));
      }
    }
    this.bodyStyles = new TableBodyStyles(
      styles,
      defaults,
      cellPadding,
      columns.map((column) => column.id),
    );
    this.bodyHasFormulas =
      columns.some((column) => column.formula !== undefined || column.image?.source === "url") ||
      (options?.groupBy !== undefined && options.groupBy.length > 0);
    const resolvedExcelTable =
      (schema as SchemaDefinition<T, any, any, any, any, any, any, any>).kind === "excel-table"
        ? resolveExcelTableOptions({
            autoFilter: options?.autoFilter,
            columns,
            context,
            hasMerges: false,
            id: tableId,
            name: options?.name,
            style: options?.style,
            totalsRow: options?.totalsRow,
            textOverflow,
            ...(this.crossTables ? { tables: this.crossTables } : {}),
          })
        : undefined;
    if (resolvedExcelTable) {
      if (title) {
        throw new Error(
          "Excel-table mode does not support rendered title rows. Use report mode for table chrome.",
        );
      }
      if (options?.render?.groupHeaders) {
        throw new Error(
          "Excel-table mode does not support grouped header rendering. Use report mode for structural header bands.",
        );
      }
    }
    const summaryBindings = createSummaryBindings(columns);
    const storeFormulaValues = storesFormulaValues(options?.formulaValues, schema.kind);
    if (resolvedExcelTable && options?.groupBy && options.groupBy.length > 0) {
      throw new Error(
        `Table '${tableId}': an Excel table cannot hold label or subtotal rows, so it has no groupBy. Use a report schema (createSchema) to group rows.`,
      );
    }
    const subRowGroups = resolveSubRowGroups(options?.groupSubRows);
    const rowGroups = resolvedExcelTable
      ? undefined
      : resolveRowGroupLevels({
          tableId,
          levels: options?.groupBy,
          columns,
          subRows: subRowGroups,
        });
    this.state = {
      tableId,
      theme: options?.theme ?? schema.theme,
      title,
      context,
      render: options?.render,
      schema,
      selection,
      columns,
      stats: createPlannerStats(columns, cellPadding.widths),
      summaryBindings,
      defaults,
      paddingWidths: cellPadding.widths,
      committedLogicalRows: 0,
      committedPhysicalRows: 0,
      logicalRows: summaryBindings.some((binding) => binding.definition.formula)
        ? new LogicalRowStarts(rowGroups !== undefined)
        : undefined,
      merges: [],
      hyperlinks: [],
      images: [],
      spool,
      autoFilter: false,
      excelTable: resolvedExcelTable,
      subRowGroups,
      ...(rowGroups ? { rowGroups } : {}),
      totalsRowStatsByColumnId: new Map(
        resolvedExcelTable?.totalsRow
          ? columns.flatMap((column) =>
              column.totalsRow?.function
                ? [[column.id, createExcelTotalsRowStats(column.totalsRow.function)] as const]
                : [],
            )
          : [],
      ),
      storeFormulaValues,
      summaryRangeStatsByColumnId: new Map(
        storeFormulaValues
          ? summaryBindings.flatMap((binding) =>
              binding.definition.formula
                ? [[binding.columnId, createFormulaRangeStats()] as const]
                : [],
            )
          : [],
      ),
    };

    for (const [source, needs] of tableReads) {
      source.prepareRead(tableId, needs, storesFormulaValues(options?.formulaValues, schema.kind));
      this.readsFrom.push(source);
    }
    this.resolveExcelTableAgain =
      resolvedExcelTable && this.crossTables
        ? () =>
            resolveExcelTableOptions({
              autoFilter: options?.autoFilter,
              columns,
              context,
              hasMerges: false,
              id: tableId,
              name: options?.name,
              style: options?.style,
              totalsRow: options?.totalsRow,
              textOverflow,
              tables: this.crossTables,
            })
        : undefined;

    this.state.autoFilter = resolveAutoFilter({
      autoFilter: resolvedExcelTable ? false : options?.reportAutoFilter,
      merges: this.state.merges,
      tableId,
      mode: "stream",
      warn: false,
    });

    const widthState = initCompiledWidthState(columns, this.state.stats.columnWidths);
    this.compiledWidths = widthState.widths;
    this.compiledWidthCapped = widthState.widthCapped;
    this.compiledNumericText = widthState.numericTextFlags;
    this.xmlWriter = new XmlChunkWriter(
      this.state.spool instanceof CompressedSheetSpool
        ? COMPRESSED_CHUNK_CHARACTERS
        : ROW_CHUNK_CHARACTERS,
    );
    this.totalsRowStatsByColIndex = columns.map((column) =>
      this.state.totalsRowStatsByColumnId.get(column.id),
    );
    this.summaryRangeStatsByColIndex = columns.map((column) =>
      this.state.summaryRangeStatsByColumnId.get(column.id),
    );
    this.hasTotalsRowStats = this.state.totalsRowStatsByColumnId.size > 0;
    this.hasSummaryRangeStats = this.state.summaryRangeStatsByColumnId.size > 0;

    if (rowGroups) {
      const summaries = columns.map((column) => normalizeSummaryInput(column.summary));
      this.grouper = new StreamRowGrouper<T>({
        tableId,
        levels: rowGroups,
        columns,
        summaries,
        subtotalIndexes: rowGroupSubtotalIndexes(summaries),
        ctx: context,
        storeFormulaValues,
        headerRows: buildReportChrome({
          columns: columns.map((column) => ({ groupPath: column.groupPath ?? [] })),
          title,
          render: options?.render,
        }).headerHeight,
        rowHeight: defaults?.rowHeight,
        styles: new RowGroupStyles(styles, defaults, rowGroups),
        sharedStrings,
        textOverflow,
        records: (first, last) => this.state.logicalRows?.between(first, last) ?? [],
        tables: () => this.crossTables,
      });
    }
  }

  private readonly grouper: StreamRowGrouper<T> | undefined;
  private rowGroupsClosed = false;

  /**
   * Writes the subtotal rows of the groups still open once the last row is committed. Runs when the
   * workbook is finalized, after every commit has reached the spool.
   */
  async closeRowGroups() {
    if (!this.grouper || this.rowGroupsClosed || this.failure) return;
    this.rowGroupsClosed = true;
    const finished = this.grouper.finish(this.state.committedPhysicalRows);
    if (finished.rows === 0) return;
    assertRowCount(
      this.sheetName,
      (this.headerRows ?? 1) + this.state.committedPhysicalRows + finished.rows,
    );
    this.state.committedPhysicalRows += finished.rows;
    if (this.bodyHasFormulas) collectFutureFunctionNames(finished.xml, this.bodyFutureFunctions);
    await this.state.spool.append(encodeRowChunk(finished.xml));
  }

  /** Called by the sheet that owns the table, so limit errors can name the sheet. */
  bindToSheet(sheetName: string, hyperlinkBudget?: SheetHyperlinkBudget) {
    this.sheetName = sheetName;
    if (hyperlinkBudget) this.hyperlinkBudget = hyperlinkBudget;
    assertColumnCount(sheetName, this.state.columns.length);
  }

  /** Whether this table belongs to the workbook of `styles`: a workbook has one collector. */
  belongsTo(styles: StylesCollector) {
    return this.styles === styles;
  }

  get id() {
    return this.state.tableId;
  }

  /** This table as other tables read it. */
  asBoundTable(nextKey: () => number): BoundTable {
    if (!this.bound) {
      const data = new FoldedTableData();
      // Column totals cost a few numbers each: every column keeps them.
      data.register({
        stats: new Set(this.state.columns.map((_, index) => index)),
        lookups: new Set(),
        criteria: new Set(),
      });
      const excelTable = this.state.excelTable;
      const table: BoundTable = {
        key: nextKey(),
        label: `table '${this.state.tableId}' on sheet '${this.sheetName}'`,
        kind: excelTable ? "excel-table" : "report",
        ...(excelTable ? { excelTableName: excelTable.name } : {}),
        columns: this.state.columns.map((column, columnIndex) => {
          const totalsRow = excelTable?.totalsRow
            ? excelTable.totalsRowColumns[columnIndex]?.totalsRow
            : undefined;
          return {
            id: column.id,
            headerLabel: column.headerLabel,
            summaryCount: excelTable ? 0 : (column.summary?.length ?? 0),
            hasTotals: Boolean(totalsRow && !("label" in totalsRow)),
          };
        }),
        rowCount: () => this.state.committedPhysicalRows,
        data: this.boundTableData(data),
        ...(this.state.rowGroups ? { grouped: true } : {}),
      };
      this.bound = { table, data };
    }
    return this.bound.table;
  }

  private boundTableData(folded: FoldedTableData): BoundTableData {
    return {
      stats: (column) => folded.stats(column),
      lookup: (where, take) => folded.lookup(where, take),
      criteria: (where, value) => folded.criteria(where, value),
      summary: (column, index) => this.boundSummary(column, index),
    };
  }

  /** A summary or totals cell, as a table that reads this one stores it. */
  private boundSummary(columnIndex: number, index: number) {
    const column = this.state.columns[columnIndex];
    if (!column) return undefined;
    if (this.state.excelTable) {
      if (index > 0) return undefined;
      const value = finalizeExcelTotalsRowValuesByColumnId(
        this.state.excelTable,
        this.state.totalsRowStatsByColumnId,
      ).get(column.id);
      return value ?? undefined;
    }
    const binding = this.state.summaryBindings.find(
      (candidate) => candidate.columnId === column.id && candidate.summaryIndex === index,
    );
    if (!binding) return undefined;
    const planned = buildPlannedSummaries([binding], this.state.columns, this.state.context)[0]!;
    if (!binding.definition.formula) return planned.value;
    const stats = this.state.summaryRangeStatsByColumnId.get(column.id);
    if (!stats) return undefined;
    try {
      const value = resolveSummaryValue({
        definition: binding.definition,
        value: planned.value,
        formulaContext: {
          startRow: 1,
          endRow: this.state.committedPhysicalRows,
          column: 0,
          ...(this.crossTables ? { tables: this.crossTables } : {}),
        },
        rangeStats: () => stats,
      });
      if (!isPlannedFormulaCell(value)) return value;
      return formulaCellResult(value) === undefined ? undefined : value;
    } catch {
      return undefined;
    }
  }

  /**
   * Registers what table `readerId` reads of this one. Streamed rows are not kept, so this must
   * happen before any row of this table is committed.
   */
  prepareRead(
    readerId: string,
    needs: { stats: Set<number>; lookups: Set<string>; criteria: Set<string> } | undefined,
    storesValues: boolean,
  ) {
    if (storesValues && this.state.committedLogicalRows > 0) {
      throw new Error(
        `Table '${readerId}' reads table '${this.state.tableId}', which already has rows. Streamed rows are not kept, so the values its formulas store would miss them: declare '${readerId}' before committing rows to '${this.state.tableId}'.`,
      );
    }
    if (this.readBy) {
      throw new Error(
        `Table '${readerId}' reads table '${this.state.tableId}', which table '${this.readBy}' has already read. Declare every table that reads '${this.state.tableId}' before committing rows to any of them.`,
      );
    }
    if (needs) this.bound!.data.register(needs);
  }

  /** Called on the first commit of a table that reads this one: this table is complete. */
  sealForReader(readerId: string) {
    if (this.failure) this.assertWritable();
    this.readBy ??= readerId;
  }

  /**
   * Commits one batch atomically. Every row is expanded and serialized before anything reaches the
   * spool, so a batch that throws (a bad value, a limit, a callback) leaves the table as it was and
   * can be retried. A failure while writing to the spool cannot be undone: the table then rejects
   * every later commit, and the workbook refuses to finish, both naming the original cause.
   */
  async commit(batch: StreamTableCommit<T>) {
    this.assertWritable();
    if (this.readBy) {
      throw new Error(
        `Cannot commit rows to table '${this.state.tableId}': table '${this.readBy}' reads it and has started committing rows, so its formulas and stored values are already written. Commit every row of '${this.state.tableId}' before the first row of '${this.readBy}'.`,
      );
    }
    for (const source of this.readsFrom) source.sealForReader(this.state.tableId);

    // The title and group header rows are known now, so body rows are spooled at their final row
    // numbers within the table and need no renumbering when the sheet is written.
    const headerRows = (this.headerRows ??= this.state.excelTable
      ? 1
      : buildReportChrome({
          columns: this.state.columns.map((column) => ({ groupPath: column.groupPath ?? [] })),
          title: this.state.title,
          render: this.state.render,
        }).headerHeight);
    const preparedBatch =
      this.state.spool instanceof CompressedSheetSpool ? this.state.spool.startBatch() : undefined;
    const chunks: Uint8Array[] = [];
    const chunkSink = preparedBatch ?? chunks;
    const pivotRows: Array<(column: number) => ReturnType<typeof pivotValueOf>> = [];
    // Rows of a table other tables read, folded once the batch is planned.
    const foldedRows: CellData[][] | undefined = this.bound?.data.hasFolds ? [] : undefined;
    let pendingNotes = "";
    const noteChunks: Uint8Array[] = [];
    // Everything below is synchronous until the batch is fully planned, so concurrent commits
    // cannot interleave their state changes.
    const checkpoint = this.checkpoint();

    const grouperCheckpoint = this.grouper?.checkpoint();
    const canFastSingleRow =
      batch.rows.length > 0 && !this.grouper && this.compiled.canUseSingleRowFastPath;
    const batchFunctions = new Set<string>();
    let scannedCompiledFormulas = false;
    const defaultRowHeight = this.state.defaults?.rowHeight ?? 0;

    try {
      for (const row of batch.rows) {
        if (
          canFastSingleRow &&
          tryEvaluateSingleRow(
            this.compiled,
            row,
            this.state.committedLogicalRows,
            headerRows - 1 + this.state.committedPhysicalRows,
            this.state.context,
            this.textOverflow,
            this.state.storeFormulaValues,
          )
        ) {
          const rowValues = this.compiled.rowValues;
          assertRowCount(this.sheetName, headerRows + this.state.committedPhysicalRows + 1);
          const startRow = this.state.committedPhysicalRows;
          if (foldedRows) foldedRows.push(rowValues.slice());
          if (this.pivots.length > 0) {
            const snapshot = rowValues.slice();
            pivotRows.push((column) => pivotValueOf(snapshot[column]));
          }
          this.state.logicalRows?.record(this.state.committedLogicalRows, startRow, 1);
          if (this.hasTotalsRowStats) {
            for (let i = 0; i < this.totalsRowStatsByColIndex.length; i += 1) {
              const stats = this.totalsRowStatsByColIndex[i];
              if (stats) stepExcelTotalsRowCell(stats, rowValues[i] ?? null);
            }
          }
          if (this.hasSummaryRangeStats) {
            for (let i = 0; i < this.summaryRangeStatsByColIndex.length; i += 1) {
              const stats = this.summaryRangeStatsByColIndex[i];
              if (stats) stepFormulaRangeStats(stats, rowValues[i] ?? null);
            }
          }
          writeCompiledSingleRow(
            this.xmlWriter,
            chunkSink,
            this.compiled,
            row,
            this.state.committedLogicalRows,
            headerRows + this.state.committedPhysicalRows + 1,
            this.state.context,
            this.sharedStrings,
            this.bodyStyles,
            this.textOverflow,
            defaultRowHeight,
            this.compiledWidths,
            this.compiledWidthCapped,
            this.compiledNumericText,
            true,
            this.fontOfStyle,
          );
          if (this.compiled.hasFormulas && !scannedCompiledFormulas) {
            for (const column of this.compiled.columns) {
              if (column.singleRowFormula)
                collectFutureFunctionNames(column.singleRowFormula(0), batchFunctions);
            }
            scannedCompiledFormulas = true;
          }
          this.state.committedLogicalRows += 1;
          this.state.committedPhysicalRows += 1;
          continue;
        }

        // Sync fast-path width/numericText arrays into state.stats before the general path runs.
        this.syncCompiledStatsToState();

        if (this.grouper) {
          const inserted = this.grouper.beforeRecord(
            row,
            this.state.committedLogicalRows,
            this.state.committedPhysicalRows,
          );
          if (inserted.rows > 0) {
            assertRowCount(
              this.sheetName,
              headerRows + this.state.committedPhysicalRows + inserted.rows,
            );
            if (this.bodyHasFormulas) {
              collectFutureFunctionNames(inserted.xml, batchFunctions);
            }
            this.xmlWriter.write(inserted.xml, chunkSink);
            this.state.committedPhysicalRows += inserted.rows;
          }
        }
        const expanded = expandCommittedRow(
          this.state.columns,
          row,
          this.state.committedLogicalRows,
          headerRows - 1 + this.state.committedPhysicalRows,
          this.state.schema.kind,
          this.state.excelTable?.name,
          this.state.context,
          this.textOverflow,
          this.state.storeFormulaValues,
          this.crossTables,
          canFastSingleRow ? this.compiled.transformedValues : undefined,
        );
        if (foldedRows) {
          for (let subRow = 0; subRow < expanded.height; subRow += 1) {
            foldedRows.push(
              expanded.valuesByColumn.map((values) =>
                values.length === 1 ? (subRow === 0 ? values[0]! : null) : (values[subRow] ?? null),
              ),
            );
          }
        }
        assertRowCount(
          this.sheetName,
          headerRows + this.state.committedPhysicalRows + expanded.height,
        );
        const startRow = this.state.committedPhysicalRows;
        const endRow = startRow + expanded.height - 1;
        if (this.pivots.length > 0) {
          if (expanded.height > 1) {
            throw new Error(
              `Pivot "${this.pivots[0]!.definition.id}": table "${this.state.tableId}" expands rows into sub-rows, which pivots do not support.`,
            );
          }
          pivotRows.push((column) => pivotValueOf(expanded.valuesByColumn[column]?.[0]));
        }
        this.state.logicalRows?.record(this.state.committedLogicalRows, startRow, expanded.height);
        // Before the stats: a link written as HYPERLINK() is a formula cell, which COUNTA and the
        // totals row count even when it shows nothing.
        this.routeHyperlinks(expanded);

        updateColumnWidthStats({
          columns: this.state.columns,
          expandedRow: expanded,
          widths: this.state.stats.columnWidths,
          paddingWidths: this.state.paddingWidths,
        });
        trackNumericText(
          this.state.columns,
          expanded.valuesByColumn,
          this.state.stats.numericTextColumns,
        );
        this.syncStateStatsToCompiled();
        if (this.state.totalsRowStatsByColumnId.size > 0)
          updateExcelTotalsRowStats({
            columns: this.state.columns,
            expandedRow: expanded,
            statsByColumnId: this.state.totalsRowStatsByColumnId,
          });
        if (this.state.summaryRangeStatsByColumnId.size > 0) {
          this.state.columns.forEach((column, columnIndex) => {
            const stats = this.state.summaryRangeStatsByColumnId.get(column.id);
            if (!stats) return;
            for (const value of expanded.valuesByColumn[columnIndex] ?? []) {
              stepFormulaRangeStats(stats, value);
            }
          });
        }

        if (expanded.height > 1) {
          expanded.valuesByColumn.forEach((values, columnIndex) => {
            // A sparkline is drawn in each sub-row, as the buffered builder writes it: no merge.
            if (values.length !== 1 || this.state.columns[columnIndex]?.sparkline) return;
            this.state.merges.push({
              startRow,
              endRow,
              startCol: columnIndex,
              endCol: columnIndex,
            });
          });

          if (this.state.autoFilter) {
            this.state.autoFilter = resolveAutoFilter({
              autoFilter: true,
              merges: this.state.merges,
              tableId: this.state.tableId,
              mode: "stream",
            });
          }
        }

        const fragment = appendExpandedRowXml({
          columns: this.state.columns,
          expandedRow: expanded,
          startingRowIndex: headerRows + this.state.committedPhysicalRows,
          sharedStrings: this.sharedStrings,
          textOverflow: this.textOverflow,
          styleIndexesByRow: expanded.stylesByRow.map((rowStyles, subRowIndex) => {
            const rowValue = (index: number) => {
              const values = expanded.valuesByColumn[index];
              return values?.[subRowIndex] ?? values?.[0];
            };
            return rowStyles.map((style, columnIndex) =>
              this.bodyStyles.resolve(columnIndex, {
                style,
                hyperlink: expanded.hyperlinksByColumn?.[columnIndex]?.[subRowIndex],
                value: expanded.valuesByColumn[columnIndex]?.[subRowIndex],
                rowValue,
              }),
            );
          }),
          rowHeight: this.state.defaults?.rowHeight,
          subRowGroups: this.state.subRowGroups,
          ...(this.state.rowGroups
            ? {
                rowGroups: {
                  levels: this.state.rowGroups.length,
                  collapsed: this.state.rowGroups.map((level) => level.collapsed),
                  subRows: this.state.subRowGroups,
                },
              }
            : {}),
          fontOfStyle: this.fontOfStyle,
        });

        if (this.bodyHasFormulas) {
          collectFutureFunctionNames(fragment, batchFunctions);
        }
        this.xmlWriter.write(fragment, chunkSink);
        this.grouper?.afterRecord(
          row,
          this.state.committedLogicalRows,
          startRow,
          expanded.height,
          expanded.valuesByColumn,
        );
        expanded.notesByColumn?.forEach((notes, columnIndex) => {
          notes.forEach((note, subRowIndex) => {
            if (!note) return;
            this.noteCount += 1;
            pendingNotes += serializeSpooledNote({
              row: 1 + this.state.committedPhysicalRows + subRowIndex,
              column: columnIndex,
              text: fitCellText(
                `${this.state.columns[columnIndex]!.id} note`,
                note.text,
                this.textOverflow,
              ),
              authorId: this.notes!.authors.id(note.author),
            });
          });
        });
        expanded.imagesByColumn?.forEach((images, columnIndex) => {
          images.forEach((image, subRowIndex) => {
            if (!image) return;
            this.state.images.push({
              row: 1 + this.state.committedPhysicalRows + subRowIndex,
              column: columnIndex,
              data: image.data,
              mediaType: image.mediaType,
              alt: image.alt,
              size: image.size,
              padding: image.padding,
            });
          });
        });
        this.state.committedLogicalRows += 1;
        this.state.committedPhysicalRows += expanded.height;
        if (pendingNotes.length >= ROW_CHUNK_CHARACTERS) {
          noteChunks.push(encodeRowChunk(pendingNotes));
          pendingNotes = "";
        }
      }
      this.xmlWriter.flush(chunkSink);
      this.syncCompiledStatsToState();
      if (pendingNotes) noteChunks.push(encodeRowChunk(pendingNotes));
    } catch (error) {
      // Discard any partial bytes buffered in xmlWriter for the failed batch.
      this.xmlWriter.discard();
      preparedBatch?.discard();
      // A group reducer that threw may have changed an object accumulator in place, which cannot
      // be undone: the table then stops accepting rows, as with the table's own reducers.
      const unsafeGroups =
        this.grouper?.reducerFailed === true && this.grouper.holdsObjectAccumulators();
      this.restore(checkpoint);
      if (grouperCheckpoint) this.grouper!.restore(grouperCheckpoint);
      if (unsafeGroups) {
        this.failure ??= {
          error: new Error(
            `a group summary reducer threw (${error instanceof Error ? error.message : String(error)}) and may have changed its accumulator in place`,
            { cause: error },
          ),
        };
      }
      throw error;
    } finally {
      if (this.compiledTable) this.compiledTable.transformedValues.length = 0;
    }

    this.stepSummaries(batch.rows, checkpoint, grouperCheckpoint);
    for (const name of batchFunctions) this.bodyFutureFunctions.add(name);
    if (foldedRows) for (const cells of foldedRows) this.bound!.data.feed(cells);

    const write = this.writes.then(async () => {
      // A batch planned before the workbook was sealed still lands; only a failed write stops it.
      if (this.failure) this.assertWritable();
      try {
        if (this.state.spool instanceof CompressedSheetSpool && preparedBatch) {
          await this.state.spool.appendPreparedBatch(preparedBatch);
        } else {
          for (const chunk of chunks) {
            await this.state.spool.append(chunk);
          }
        }
        // Notes go to their own spool, created on the first note.
        if (noteChunks.length > 0) this.noteSpool ??= await this.notes!.createSpool();
        for (const chunk of noteChunks) {
          await this.noteSpool!.append(chunk);
        }
        for (const pivot of this.pivots) {
          for (const valueOf of pivotRows) pivot.add(valueOf);
        }
      } catch (error) {
        this.failure ??= { error };
        throw error;
      }
    });
    this.writes = write.catch(() => {});
    await write;
  }

  /**
   * Runs the summary reducers over a batch that is otherwise fully planned, so a bad row never
   * reaches them. A reducer may change its accumulator in place, which cannot be undone without a
   * copy: when one throws, a value accumulator (number, string, ...) is restored and the batch can
   * be retried, but an object accumulator may be half updated, so the table stops accepting rows.
   */
  private stepSummaries(
    rows: readonly T[],
    checkpoint: ReturnType<typeof this.checkpoint>,
    grouperCheckpoint: ReturnType<StreamRowGrouper<T>["checkpoint"]> | undefined,
  ) {
    const bindings = this.state.summaryBindings;
    if (bindings.length === 0 && this.blockReducers.length === 0) return;
    const firstRowIndex = checkpoint.committedLogicalRows;
    const stepContext = { ctx: this.state.context };
    let current: string | undefined;
    let block: (typeof this.blockReducers)[number] | undefined;
    try {
      for (const binding of bindings) {
        current = `a summary reducer of column '${binding.columnId}'`;
        let accumulator = binding.runtime.accumulator;
        for (let index = 0; index < rows.length; index += 1) {
          accumulator = binding.definition.step(
            accumulator,
            rows[index]!,
            firstRowIndex + index,
            stepContext,
          );
        }
        binding.runtime.accumulator = accumulator;
      }
      for (const entry of this.blockReducers) {
        const { blockId, slot, reducer, runtime } = entry;
        block = entry;
        current = `reduce() of block "${blockId}" (${slot})`;
        let accumulator = runtime.accumulator;
        for (let index = 0; index < rows.length; index += 1) {
          accumulator = reducer.step(accumulator, rows[index]!, firstRowIndex + index);
        }
        runtime.accumulator = accumulator;
      }
    } catch (error) {
      // The batch's group rows and group reducers ran before these reducers: undo them too. A group
      // reducer that kept an object may have changed it in place, which cannot be undone.
      const isObject = (accumulator: unknown) =>
        typeof accumulator === "object" && accumulator !== null;
      const unsafe =
        [...checkpoint.accumulators, ...checkpoint.blockAccumulators].some(isObject) ||
        (grouperCheckpoint?.stack.some((open) => open.accumulators?.some(isObject)) ?? false);
      this.restore(checkpoint);
      if (grouperCheckpoint) this.grouper!.restore(grouperCheckpoint);
      if (unsafe) {
        this.failure ??= {
          error: new Error(
            `${current} threw (${error instanceof Error ? error.message : String(error)}) and may have changed its accumulator in place`,
            { cause: error },
          ),
        };
      }
      throw block ? blockReducerError(block.blockId, block.slot, block.label, error) : error;
    }
  }

  /** Resolves once every commit already started has reached the spool. */
  async drain() {
    await this.writes;
  }

  private assertWritable() {
    if (this.failure) {
      const cause = this.failure.error;
      throw new Error(
        `Cannot use table '${this.state.tableId}': an earlier commit failed (${cause instanceof Error ? cause.message : String(cause)}). Start a new workbook.`,
        { cause },
      );
    }
    if (this.sealed) {
      throw new Error(
        `Cannot commit rows to table '${this.state.tableId}': the workbook has already been finalized.`,
      );
    }
  }

  /**
   * Writes each link of a planned record as a `<hyperlink>` record, kept until the sheet is
   * written, or as a `HYPERLINK()` formula in its cell, which keeps nothing.
   */
  private routeHyperlinks(expanded: ReturnType<typeof expandCommittedRow<T>>) {
    const linksByColumn = expanded.hyperlinksByColumn;
    if (!linksByColumn) return;
    // Row by row, as the buffered writer goes, so both turn the same links into formulas once the
    // sheet runs out of link records.
    for (let subRowIndex = 0; subRowIndex < expanded.height; subRowIndex += 1) {
      linksByColumn.forEach((links, columnIndex) => {
        const hyperlink = links?.[subRowIndex];
        if (!hyperlink) return;
        const column = this.state.columns[columnIndex]!;
        if (
          routeHyperlink(
            this.hyperlinkBudget,
            hyperlink,
            this.sheetName,
            column.id,
            // A grouped table's sheet rows include its label and subtotal rows: name the record.
            this.grouper
              ? this.state.committedLogicalRows + 1
              : this.state.committedPhysicalRows + subRowIndex + 1,
          ) === "link"
        ) {
          this.state.hyperlinks.push({
            ref: toCellRef(1 + this.state.committedPhysicalRows + subRowIndex, columnIndex),
            target: hyperlink.target,
            tooltip: hyperlink.tooltip,
          });
          return;
        }
        const value = expanded.valuesByColumn[columnIndex]?.[subRowIndex] ?? null;
        // The lower rows of a value merged across the record need no link of their own.
        if (subRowIndex > 0 && value === null) return;
        // The array can be the accessor's own result, so it is copied, not changed.
        const values = [...expanded.valuesByColumn[columnIndex]!];
        values[subRowIndex] = hyperlinkFormulaCell(hyperlink.target, value, column.id);
        expanded.valuesByColumn[columnIndex] = values;
      });
    }
  }

  private syncCompiledStatsToState() {
    const cols = this.state.columns;
    const widthMap = this.state.stats.columnWidths;
    const numericSet = this.state.stats.numericTextColumns;
    for (let i = 0; i < cols.length; i += 1) {
      const id = cols[i]!.id;
      widthMap.set(id, this.compiledWidths[i]!);
      if (this.compiledNumericText[i]) numericSet.add(id);
    }
  }

  private syncStateStatsToCompiled() {
    const cols = this.state.columns;
    const widthMap = this.state.stats.columnWidths;
    const numericSet = this.state.stats.numericTextColumns;
    for (let i = 0; i < cols.length; i += 1) {
      const col = cols[i]!;
      const w = widthMap.get(col.id) ?? 0;
      this.compiledWidths[i] = w;
      if (
        col.width !== undefined ||
        (col.maxWidth !== undefined &&
          w === col.maxWidth &&
          (col.minWidth === undefined || col.maxWidth >= col.minWidth))
      ) {
        this.compiledWidthCapped[i] = 1;
      }
      if (numericSet.has(col.id)) this.compiledNumericText[i] = 1;
    }
  }

  /** Captures what a batch changes, so a batch that throws can be undone. Cost is per column, not per row. */
  private checkpoint() {
    this.syncCompiledStatsToState();
    const state = this.state;
    return {
      committedLogicalRows: state.committedLogicalRows,
      committedPhysicalRows: state.committedPhysicalRows,
      merges: state.merges.length,
      hyperlinks: state.hyperlinks.length,
      hyperlinkRecords: this.hyperlinkBudget.records,
      images: state.images.length,
      autoFilter: state.autoFilter,
      // Reducers run last and only over a planned batch; see `stepSummaries`.
      accumulators: state.summaryBindings.map((binding) => binding.runtime.accumulator),
      blockAccumulators: this.blockReducers.map(({ runtime }) => runtime.accumulator),
      columnWidths: new Map(state.stats.columnWidths),
      compiledWidths: this.compiledWidths.slice(),
      compiledWidthCapped: this.compiledWidthCapped.slice(),
      compiledNumericText: this.compiledNumericText.slice(),
      numericTextColumns: new Set(state.stats.numericTextColumns),
      totalsRowStats: [...state.totalsRowStatsByColumnId.values()].map((stats) => ({
        stats,
        copy: { ...stats },
        values: stats.values?.length,
      })),
      summaryRangeStats: [...state.summaryRangeStatsByColumnId.values()].map((stats) => ({
        stats,
        copy: { ...stats },
      })),
      sharedStrings: this.sharedStrings.checkpoint(),
      // Planning a row registers its cell styles; a batch that fails keeps none of them.
      styles: this.styles.checkpoint(),
      // Note text waits in the batch until it is written, so only the count and authors change.
      noteCount: this.noteCount,
      noteAuthors: this.notes?.authors.checkpoint(),
    };
  }

  private restore(checkpoint: ReturnType<typeof this.checkpoint>) {
    const state = this.state;
    state.committedLogicalRows = checkpoint.committedLogicalRows;
    state.committedPhysicalRows = checkpoint.committedPhysicalRows;
    // `logicalRows` needs no undo: it is indexed by record, and the next batch overwrites the
    // starts of the records restored away here.
    state.merges.length = checkpoint.merges;
    state.hyperlinks.length = checkpoint.hyperlinks;
    this.hyperlinkBudget.records = checkpoint.hyperlinkRecords;
    state.images.length = checkpoint.images;
    state.autoFilter = checkpoint.autoFilter;
    state.summaryBindings.forEach((binding, index) => {
      binding.runtime.accumulator = checkpoint.accumulators[index];
    });
    this.blockReducers.forEach(({ runtime }, index) => {
      runtime.accumulator = checkpoint.blockAccumulators[index];
    });
    state.stats.columnWidths.clear();
    checkpoint.columnWidths.forEach((width, id) => state.stats.columnWidths.set(id, width));
    this.compiledWidths.set(checkpoint.compiledWidths);
    this.compiledWidthCapped.set(checkpoint.compiledWidthCapped);
    this.compiledNumericText.set(checkpoint.compiledNumericText);
    state.stats.numericTextColumns = new Set(checkpoint.numericTextColumns);
    for (const { stats, copy, values } of checkpoint.totalsRowStats) {
      // `min` and `max` only exist once a number was seen, so drop keys the snapshot did not have.
      for (const key of Object.keys(stats)) {
        if (!(key in copy)) delete (stats as Record<string, unknown>)[key];
      }
      Object.assign(stats, copy);
      if (stats.values && values !== undefined) stats.values.length = values;
    }
    for (const { stats, copy } of checkpoint.summaryRangeStats) Object.assign(stats, copy);
    this.sharedStrings.rollback(checkpoint.sharedStrings);
    this.styles.rollback(checkpoint.styles);
    this.bodyStyles.forgetStylesFrom(checkpoint.styles.xfs);
    this.compiledTable?.resetStyleCaches();
    this.grouper?.forgetStylesFrom(checkpoint.styles.xfs);
    this.noteCount = checkpoint.noteCount;
    if (checkpoint.noteAuthors !== undefined) this.notes?.authors.rollback(checkpoint.noteAuthors);
  }

  finalizeSummaries(): PlannedSummaryCell[] {
    return buildPlannedSummaries(
      this.state.summaryBindings,
      this.state.columns,
      this.state.context,
    );
  }

  /**
   * Fits the auto widths to the summary and totals cells. The columns are written before those
   * rows, so their stored values are worked out here, where only their values matter.
   */
  private widenColumnsForTrailers(
    summaries: PlannedSummaryCell[],
    totalsRowValue: (columnIndex: number, columnId: string) => CellData,
  ) {
    const defaults = this.state.defaults;
    const widths = this.state.stats.columnWidths;
    const columnById = new Map(this.state.columns.map((column) => [column.id, column]));
    // Each summary row resolves its cells on demand, for summaries that read another with
    // refs.summary(id), to the left or to the right.
    const rows = new Map<number, (columnId: string) => SummaryResolvedValue | undefined>();
    const summaryRowOf = (index: number) => {
      const known = rows.get(index);
      if (known) return known;
      const entries = new Map(
        summaries
          .filter((entry) => entry.summaryIndex === index)
          .map((entry) => [entry.columnId, entry]),
      );
      const refs = {
        row: 0,
        column: (columnId: string) => {
          const position = this.state.columns.findIndex((column) => column.id === columnId);
          return position >= 0 && entries.has(columnId) ? position : undefined;
        },
        value: (columnId: string): CellData | undefined =>
          valueOf(columnId) as CellData | undefined,
      };
      const valueOf = lazySummaryRow((columnId): SummaryResolvedValue | undefined => {
        const summary = entries.get(columnId);
        const column = columnById.get(columnId);
        const definition = summary && column?.summary?.[summary.summaryIndex];
        if (!summary || !column || !definition) return undefined;
        return resolveSummaryValue({
          definition,
          value: summary.value,
          owner: { columnId: column.id, summaryIndex: summary.summaryIndex },
          rangeStats: this.state.summaryRangeStatsByColumnId.has(column.id)
            ? () => this.state.summaryRangeStatsByColumnId.get(column.id)!
            : undefined,
          formulaContext: {
            startRow: 1,
            endRow: this.state.committedPhysicalRows,
            column: 0,
            logicalRows: [],
            summaryRow: refs,
            ...(this.crossTables ? { tables: this.crossTables } : {}),
          },
        });
      });
      rows.set(index, valueOf);
      return valueOf;
    };
    for (const summary of summaries) {
      const column = columnById.get(summary.columnId);
      const definition = column?.summary?.[summary.summaryIndex];
      if (!column || !definition) continue;
      const value = summaryRowOf(summary.summaryIndex)(column.id)!;
      const style = summary.unstyled
        ? undefined
        : withTableCellPadding(
            defaults,
            withTableDefaultSummaryStyle(defaults, summary.style),
            summaryPaddingValue(summary.value),
          );
      widenColumnForTrailer(
        widths,
        column,
        measureTrailerCellWidth(value, style, staticColumnNumFmt(column)),
      );
    }
    this.state.columns.forEach((column, columnIndex) => {
      const totalsRow = this.state.excelTable?.totalsRowColumns[columnIndex]?.totalsRow;
      if (!totalsRow) return;
      const value = totalsRowValue(columnIndex, column.id);
      const style = withTableCellPadding(
        defaults,
        withTableDefaultSummaryStyle(defaults, excelTotalsRowCellStyle(column, totalsRow)),
        value,
      );
      widenColumnForTrailer(
        widths,
        column,
        measureTrailerCellWidth(value, style, staticColumnNumFmt(column)),
      );
    });
  }

  getFinalization(): StreamTableFinalization {
    if (this.failure) this.assertWritable();
    if (this.resolveExcelTableAgain && this.state.excelTable) {
      this.state.excelTable.totalsRowColumns = this.resolveExcelTableAgain().totalsRowColumns;
    }
    const summaries = this.finalizeSummaries();
    const defaults = this.state.defaults;
    const totalsRowValuesByColumnId = finalizeExcelTotalsRowValuesByColumnId(
      this.state.excelTable,
      this.state.totalsRowStatsByColumnId,
    );
    // The value a totals cell holds decides the side its padding goes on, as in buffered mode.
    const totalsRowValue = (columnIndex: number, columnId: string) => {
      const totalsRow = this.state.excelTable?.totalsRowColumns[columnIndex]?.totalsRow;
      if (!totalsRow) return null;
      return "label" in totalsRow
        ? totalsRow.label
        : formulaCell("", totalsRowValuesByColumnId.get(columnId));
    };
    this.widenColumnsForTrailers(summaries, totalsRowValue);
    if (this.state.autoFilter || this.state.excelTable?.autoFilter) {
      widenColumnsForFilterButtons(this.state.stats.columnWidths, this.state.columns);
    }
    return {
      tableId: this.state.tableId,
      theme: this.state.theme,
      kind: this.state.schema.kind,
      ...(this.crossTables ? { crossTables: this.crossTables } : {}),
      ...(this.bound ? { boundKey: this.bound.table.key } : {}),
      title: this.state.title,
      render: this.state.render,
      titleStyleIndex: this.state.title
        ? this.styles.addStyle(
            withTableCellPadding(defaults, withTableDefaultTitleStyle(defaults), this.state.title),
          )
        : undefined,
      // Group header cells share one style; they hold text, as in buffered mode.
      groupHeaderStyleIndex: this.styles.addStyle(
        withTableCellPadding(defaults, withTableDefaultGroupHeaderStyle(defaults), ""),
      ),
      groupHeaderFillerStyleIndex: this.styles.addStyle(
        withTableCellPadding(defaults, withTableDefaultGroupHeaderFillerStyle(defaults), null),
      ),
      columns: this.state.columns.map((column, columnIndex) => ({
        id: column.id,
        headerLabel: column.headerLabel,
        groupPath: column.groupPath,
        scopeIds: column.scopeIds,
        headerNote: column.headerNote,
        sparkline: column.sparkline as ResolvedSparklineDefinition | undefined,
        style: typeof column.style === "function" ? undefined : column.style,
        numFmt: staticColumnNumFmt(column) ?? undefined,
        totalsStyleIndex: this.styles.addStyle(
          withTableCellPadding(
            defaults,
            withTableDefaultSummaryStyle(
              defaults,
              excelTotalsRowCellStyle(
                column,
                this.state.excelTable?.totalsRowColumns[columnIndex]?.totalsRow,
              ),
            ),
            totalsRowValue(columnIndex, column.id),
          ),
        ),
        width: this.state.stats.columnWidths.get(column.id) ?? column.width ?? 8,
        hidden: column.hidden,
        summary: normalizeColumnSummary(column.summary),
      })),
      committedLogicalRows: this.state.committedLogicalRows,
      committedPhysicalRows: this.state.committedPhysicalRows,
      summaryRangeStatsByColumnId: this.state.summaryRangeStatsByColumnId,
      logicalRows: this.state.logicalRows,
      merges: [...this.state.merges],
      summaries,
      // At most 65,530 per sheet, and the table takes no rows after this.
      hyperlinks: this.state.hyperlinks,
      images: [...this.state.images],
      defaults: this.state.defaults,
      headerStyleIndexes: this.state.columns.map((column) =>
        this.styles.addStyle(
          withTableCellPadding(
            defaults,
            withTableDefaultHeaderStyle(defaults, column.headerStyle),
            column.headerLabel,
          ),
        ),
      ),
      summaryStyleIndexes: summaries.map((summary) =>
        summary.unstyled
          ? undefined
          : this.styles.addStyle(
              withTableCellPadding(
                defaults,
                withTableDefaultSummaryStyle(defaults, summary.style),
                summaryPaddingValue(summary.value),
              ),
            ),
      ),
      spool: this.state.spool,
      bodyFutureFunctions: this.bodyFutureFunctions,
      autoFilter: this.state.autoFilter,
      excelTable: this.state.excelTable,
      subRowGroups: this.state.subRowGroups,
      ...(this.state.rowGroups
        ? {
            rowGroups: this.state.rowGroups,
            recordRowRanges: this.grouper!.recordRanges,
            rowGroupPageBreaks: this.grouper!.pageBreaks,
            rowGroupConditionalFormatting: this.grouper!.conditionalFormatting,
          }
        : {}),
      noteSpool: this.noteSpool,
      noteCount: this.noteCount,
      totalsRowValuesByColumnId,
      conditionalFormatting: buildWorksheetConditionalFormatting({
        columns: this.state.columns,
        rowStart: 1,
        rowEnd: this.state.committedPhysicalRows,
        ...(this.grouper ? { rowRanges: this.grouper.recordRanges } : {}),
        columnOffset: 0,
        mode: this.state.schema.kind,
        visualDefaults: this.state.defaults,
        rowRules: this.state.schema.rows?.conditionalStyle,
      }),
      dataValidations: buildWorksheetDataValidations({
        columns: this.state.columns,
        rowStart: 1,
        rowEnd: this.state.committedPhysicalRows,
        ...(this.grouper ? { rowRanges: this.grouper.recordRanges } : {}),
        columnOffset: 0,
        mode: this.state.schema.kind,
        ...(this.crossTables ? { tables: this.crossTables } : {}),
      }),
      planner: {
        columns: this.state.columns.map((column) => ({
          id: column.id,
          groupPath: column.groupPath,
          ...(column.hidden ? { hidden: true } : {}),
        })),
        merges: [...this.state.merges],
        rows: { length: this.state.committedPhysicalRows },
        stats: {
          columnWidths: this.state.stats.columnWidths,
          numericTextColumns: this.state.stats.numericTextColumns,
        },
      },
    };
  }

  /** Rejects further commits: the workbook is being finalized or disposed. */
  seal() {
    this.sealed = true;
  }

  async close() {
    this.seal();
    await this.state.spool.close();
    await this.noteSpool?.close();
  }
}

function updateExcelTotalsRowStats<T extends object>(params: {
  columns: ReturnType<typeof resolveColumns<T>>;
  expandedRow: { valuesByColumn: CellData[][] };
  statsByColumnId: Map<string, ExcelTotalsRowStats>;
}) {
  params.columns.forEach((column, columnIndex) => {
    const stats = params.statsByColumnId.get(column.id);
    if (!stats) {
      return;
    }

    params.expandedRow.valuesByColumn[columnIndex]?.forEach((value) => {
      stepExcelTotalsRowCell(stats, value);
    });
  });
}

function finalizeExcelTotalsRowValuesByColumnId(
  excelTable: import("./types").ResolvedExcelTableOptions | undefined,
  statsByColumnId: Map<string, ExcelTotalsRowStats>,
) {
  const values = new Map<string, PrimitiveCellValue>();
  if (!excelTable?.totalsRow) {
    return values;
  }

  excelTable.totalsRowColumns.forEach((column) => {
    const totalsRow = column.totalsRow;
    const stats = statsByColumnId.get(column.id);
    if (!totalsRow || !totalsRow.function || !stats) {
      return;
    }

    values.set(column.id, finalizeExcelTotalsRowStats(stats));
  });

  return values;
}

function isStreamExcelTableInput<
  T extends object,
  TColumnId extends string,
  TSchemaContext extends SchemaContext,
>(
  params: AnyStreamTableInput<T, TColumnId, TSchemaContext>,
): params is StreamExcelTableInput<T, TColumnId, TSchemaContext> {
  return params.schema.kind === "excel-table";
}

class StreamSheetBuilder {
  private readonly tables: StreamTableBuilder<any, string, any>[] = [];
  private readonly charts: ChartPlan[] = [];
  private readonly pivots: StreamPivotPlan[] = [];
  private readonly blocks: BlockPlan[] = [];
  private readonly hyperlinkBudget = createSheetHyperlinkBudget();
  private disposed = false;

  constructor(
    private readonly name: string,
    private readonly spoolFactory: StreamSpoolFactory,
    private readonly sharedStrings: SharedStringsCollector,
    private readonly styles: StylesCollector,
    private readonly textOverflow: TextOverflowPolicy | undefined,
    private readonly layout?: SheetLayoutOptions,
    private readonly view?: SheetViewOptions,
    private readonly protection?: ResolvedSheetProtectionOptions,
    private readonly excelTableNames = createExcelTableNameRegistry(),
    private readonly state?: SheetVisibility,
    private readonly print?: SheetPrintOptions,
    private readonly noteAuthors: NoteAuthors = createNoteAuthors(),
    private readonly formulaValues?: WorkbookFormulaValues,
    private readonly timeZone?: TimeZone,
    private readonly crossTables: StreamCrossTables = {
      nonce: createCrossTableNonce(),
      nextKey: (() => {
        let key = 0;
        return () => key++;
      })(),
      tables: new Map(),
    },
    readonly place?: SheetPlace,
    private readonly compressSpool = false,
  ) {}

  async table<
    T extends object,
    TColumnId extends string,
    TSchemaContext extends SchemaContext = SchemaContext,
  >(id: string, params: AnyStreamTableInput<T, TColumnId, TSchemaContext>) {
    if (this.disposed) {
      throw new Error("Stream sheet has been disposed.");
    }

    const bound = (params as { tables?: Record<string, unknown> }).tables;
    checkTableBindingNames(id, params.schema.uses, bound);
    const sources = new Map<string, StreamTableBuilder<any, string, any>>();
    for (const [name, handle] of Object.entries(bound ?? {})) {
      const source = tableSourceOf(handle);
      if (!(source instanceof StreamTableBuilder)) {
        throw new Error(
          `Table '${id}': tables.${name} must be a table of this workbook, as returned by await sheet.table(...).`,
        );
      }
      if (!source.belongsTo(this.styles)) {
        throw new Error(`Table '${id}': tables.${name} is a table of another workbook.`);
      }
      sources.set(name, source);
    }

    if (isStreamExcelTableInput(params)) {
      this.excelTableNames.claim(resolveExcelTableName(params.name, id), this.name);
    }

    const rawSpool = await this.spoolFactory.create(`${this.name}:${id}`);
    const spool = this.compressSpool ? CompressedSheetSpool.wrap(rawSpool) : rawSpool;
    const builder = new StreamTableBuilder<T, TColumnId, TSchemaContext>(
      id,
      params.schema,
      spool,
      this.sharedStrings,
      this.styles,
      this.textOverflow,
      "context" in params ? params.context : undefined,
      params.select,
      {
        ...(isStreamExcelTableInput(params)
          ? {
              autoFilter: params.autoFilter,
              defaults: params.defaults,
              theme: params.theme,
              // Not options of an Excel table since 6.0; still checked for JavaScript callers.
              title: (params as UncheckedExcelTableChrome).title,
              render: (params as UncheckedExcelTableChrome).render,
              name: params.name,
              style: params.style,
              totalsRow: params.totalsRow,
              // Not an option of an Excel table; still checked for JavaScript callers.
              groupBy: (params as { groupBy?: readonly AnyRowGroupLevel[] }).groupBy,
              rightToLeft: this.view?.rightToLeft,
            }
          : {
              defaults: params.defaults,
              theme: params.theme,
              reportAutoFilter: params.autoFilter,
              title: params.title,
              render: params.render,
              groupSubRows: params.groupSubRows,
              groupBy: params.groupBy,
              rightToLeft: this.view?.rightToLeft,
            }),
        // Notes go to their own spool, created on the first note.
        notes: {
          authors: this.noteAuthors,
          createSpool: () => this.spoolFactory.create(`${this.name}:${id}:notes`),
        },
        formulaValues: this.formulaValues,
        timeZone: this.timeZone,
        ...(bound
          ? {
              tables: {
                sources,
                nonce: this.crossTables.nonce,
                nextKey: this.crossTables.nextKey,
              },
            }
          : {}),
      },
    );
    builder.bindToSheet(this.name, this.hyperlinkBudget);
    this.tables.push(builder);
    // Block KPIs name tables by sheet and id.
    const name = blockTableName(this.name, id);
    this.crossTables.tables.set(name, [...(this.crossTables.tables.get(name) ?? []), builder]);
    return builder;
  }

  get sheetName() {
    return this.name;
  }

  chart(id: string, spec: ChartSpec) {
    if (this.disposed) {
      throw new Error("Stream sheet has been disposed.");
    }
    this.charts.push({ id, spec });
    return this;
  }

  block(id: string, spec: BlockSpec) {
    if (this.disposed) {
      throw new Error("Stream sheet has been disposed.");
    }
    const plan = planBlock({
      id,
      spec,
      sheet: this.name,
      declared: new Set([
        ...this.tables.map((table) => table.id),
        ...this.blocks.map((block) => block.id),
      ]),
      tablesBefore: this.tables.length,
    });
    const findTable = (slot: BlockValueSlot, name: string, example: string) => {
      const found = this.crossTables.tables.get(name) ?? [];
      if (found.length !== 1) {
        throw new Error(
          found.length === 0
            ? `Block "${id}": ${slot} reads ${describeBlockTable(name, this.name)}, which is not a table of this workbook. Use a streamed table's handle: ${example}.`
            : `Block "${id}": ${slot} reads ${describeBlockTable(name, this.name)}, but several tables have that sheet and id.`,
        );
      }
      return found[0]!;
    };
    const formulaBindings = new Map<BlockValueSlot, Map<string, BoundTable>>();
    const reducers: Array<{
      label: string;
      slot: BlockValueSlot;
      builder: StreamTableBuilder<any, string, any>;
      reducer: BlockReducer;
    }> = [];
    for (const { slot, item } of blockValues(plan)) {
      if (item.reducer) {
        reducers.push({
          label: item.label,
          slot,
          builder: findTable(slot, item.reducer.table, "sales.reduce({ init, step })"),
          reducer: item.reducer,
        });
        continue;
      }
      if (!item.formula) continue;
      const bindings = new Map<string, BoundTable>();
      const builders = new Map<string, StreamTableBuilder<any, string, any>>();
      for (const name of blockFormulaTables(item.formula)) {
        const builder = findTable(slot, name, 'sales.column("revenue").sum()');
        builders.set(name, builder);
        bindings.set(name, builder.asBoundTable(this.crossTables.nextKey));
      }
      let needs: ReturnType<typeof collectTableNeeds>;
      try {
        needs = collectTableNeeds([item.formula], bindings, [...bindings.keys()], (name) =>
          describeBlockTable(name, this.name),
        );
      } catch (error) {
        if (error instanceof Error && error.name === "CrossTableError") {
          throw new Error(`Block "${id}": ${slot}: ${error.message}`, { cause: error });
        }
        throw error;
      }
      for (const [name, builder] of builders) {
        builder.prepareBlockRead(id, needs.get(bindings.get(name)!));
      }
      formulaBindings.set(slot, bindings);
    }
    // Attached last, and only once every check and init() passed: a block that throws leaves no
    // reducer stepping on the tables.
    for (const { builder } of reducers) builder.assertNoRowsForBlock(id);
    const starts = reducers.map(({ slot, label, reducer }) => {
      try {
        return reducer.init();
      } catch (error) {
        throw blockReducerError(id, slot, label, error);
      }
    });
    const reducerRuntimes = new Map<BlockValueSlot, { accumulator: unknown }>();
    reducers.forEach(({ slot, label, builder, reducer }, index) => {
      reducerRuntimes.set(
        slot,
        builder.attachBlockReducer(id, slot, label, reducer, starts[index]),
      );
    });
    plan.formulaBindings = formulaBindings;
    plan.reducerRuntimes = reducerRuntimes;
    this.blocks.push(plan);
    return this;
  }

  pivot(id: string, spec: PivotSpec) {
    if (this.disposed) {
      throw new Error("Stream sheet has been disposed.");
    }
    const source = spec?.kind === "pivot-spec" ? streamPivotSourceOf(spec) : undefined;
    if (!source) {
      throw new Error(
        `Pivot "${id}": pass a pivot made by a streamed table, such as sales.pivot({ ... }).`,
      );
    }
    this.pivots.push({ id, spec, accumulator: source.attachPivot(id, spec) });
    return createPivotChartSource(this.name, id);
  }

  async finalize() {
    for (const table of this.tables) {
      table.seal();
      await table.drain();
      await table.closeRowGroups();
    }

    const tables = this.tables.map((table) => ({
      ...table.getFinalization(),
      view: this.view,
    }));

    for (const table of this.tables) {
      await table.close();
    }

    return {
      layout: this.layout,
      name: this.name,
      protection: this.protection,
      view: this.view,
      state: this.state,
      print: this.print,
      tables,
      blocks: this.blocks.map((block) => ({ ...block })),
      charts: [...this.charts],
      pivots: [...this.pivots],
      ...(this.place !== undefined ? { place: this.place } : {}),
    };
  }

  async dispose() {
    if (this.disposed) {
      return;
    }

    this.disposed = true;
    const results = await Promise.allSettled(this.tables.map((table) => table.close()));
    for (const result of results) {
      if (result.status === "rejected") {
        throw result.reason;
      }
    }
  }
}

export class StreamWorkbookBuilder {
  private readonly sheets: StreamSheetBuilder[] = [];
  private readonly sharedStrings: SharedStringsCollector;
  private readonly styles = new StylesCollector();
  private readonly excelTableNames = createExcelTableNameRegistry();
  private readonly noteAuthors = createNoteAuthors();
  private sink: StreamWorkbookSink | undefined;
  private finished = false;
  private disposed = false;
  private disposePromise: Promise<void> | undefined;
  private readonly protection: StreamWorkbookProtection | undefined;
  private readonly textOverflow: TextOverflowPolicy | undefined;
  private readonly timeZone: TimeZone | undefined;
  private readonly properties: WorkbookProperties | undefined;
  /** Placeholder nonce and keys of the tables other tables read, and every table by name. */
  private readonly crossTables: StreamCrossTables = {
    nonce: createCrossTableNonce(),
    nextKey: (() => {
      let key = 0;
      return () => key++;
    })(),
    tables: new Map(),
  };

  constructor(
    private readonly spoolFactory: StreamSpoolFactory,
    stringMode: StreamStringMode,
    sink?: StreamWorkbookSink,
    protection?: StreamWorkbookProtection,
    textOverflow?: TextOverflowPolicy,
    private readonly formulaValues?: WorkbookFormulaValues,
    timeZone?: TimeZone,
    properties?: WorkbookProperties,
    private readonly compressSpool = false,
  ) {
    this.textOverflow = textOverflow;
    // Validates the zone name now, not when the first table opens.
    createWallClock(timeZone);
    this.timeZone = timeZone;
    assertWorkbookProperties(properties);
    this.properties = properties;
    this.sharedStrings = createStreamSharedStrings(stringMode);
    this.sink = sink;
    this.protection = protection;
  }

  static create(params: {
    spoolFactory: StreamSpoolFactory;
    sink?: StreamWorkbookSink;
    protection?: WorkbookProtectionInput;
    stringMode?: StreamStringMode;
    textOverflow?: TextOverflowPolicy;
    formulaValues?: WorkbookFormulaValues;
    timeZone?: TimeZone;
    properties?: WorkbookProperties;
    compressSpool?: boolean;
  }) {
    return new StreamWorkbookBuilder(
      params.spoolFactory,
      params.stringMode ?? "auto",
      params.sink,
      resolveWorkbookProtection(params.protection),
      params.textOverflow,
      params.formulaValues,
      params.timeZone,
      params.properties,
      params.compressSpool ?? false,
    );
  }

  sheet(name: string, options?: SheetSetupInput) {
    if (this.disposed) {
      throw new Error("Stream workbook has been disposed.");
    }

    const setup = resolveSheetSetup(name, options);
    const builder = new StreamSheetBuilder(
      name,
      this.spoolFactory,
      this.sharedStrings,
      this.styles,
      this.textOverflow,
      setup.layout,
      setup.view,
      setup.protection,
      this.excelTableNames,
      setup.state,
      setup.print,
      this.noteAuthors,
      this.formulaValues,
      this.timeZone,
      this.crossTables,
      setup.place,
      this.compressSpool,
    );
    this.sheets.push(builder);
    return builder;
  }

  async finish(sink?: StreamWorkbookSink) {
    if (this.disposed) {
      throw new Error("Stream workbook has been disposed.");
    }

    if (this.finished) {
      throw new Error("Stream workbook has already been finalized.");
    }

    const targetSink = sink ?? this.sink;
    if (!targetSink) {
      throw new Error("A stream sink is required to finalize the workbook.");
    }

    this.finished = true;
    try {
      await this.writeWorkbook(targetSink);
    } catch (error) {
      // dispose() removed the temp files the output was reading: say so, without their paths.
      const disposedDuringOutput = this.disposed;
      await this.release().catch(() => undefined);
      if (disposedDuringOutput) {
        throw new Error(
          "The workbook was disposed while its output was being written. Read the output to the end, or cancel it, before calling dispose().",
          { cause: error },
        );
      }
      throw error;
    }

    // The output is fully written: close the table spools and delete the temp files.
    await this.release();
  }

  private async writeWorkbook(targetSink: StreamWorkbookSink) {
    const finalizedSheets = orderSheetTabs(
      (await Promise.all(
        this.sheets.map((sheet) => sheet.finalize()),
      )) as StreamSheetFinalization[],
    );
    const workbookSheetDefs: WorkbookSheetEntry[] = [];
    const definedNames: WorkbookDefinedName[] = [];
    // Filled as the worksheets are written; workbook.xml, written last, declares them.
    const futureFunctions = new Set<string>();
    const worksheetParts: StreamWorksheetPart[] = [];
    const worksheetRelationshipParts: StreamWorksheetPart[] = [];
    const tableParts: StreamWorksheetPart[] = [];
    const drawingParts: StreamWorksheetPart[] = [];
    const chartParts: StreamWorksheetPart[] = [];
    const mediaParts: Array<StreamWorksheetPart & { mediaType: ImageMediaType }> = [];
    const mediaRegistry = createWorksheetMediaRegistry();
    // KPIs read tables of any sheet: their values and theme first, as they size the blocks.
    let blocksReadTables = false;
    for (const sheet of finalizedSheets) {
      if (sheet.blocks.length === 0) continue;
      blocksReadTables ||= sheet.blocks.some((block) => (block.formulaBindings?.size ?? 0) > 0);
      prepareSheetBlocks({
        sheet: sheet.name,
        blocks: sheet.blocks,
        tableThemes: new Map(sheet.tables.map((table) => [table.tableId, table.theme])),
        firstTableTheme: sheet.tables[0]?.theme,
        rightToLeft: sheet.view?.rightToLeft,
        nonce: this.crossTables.nonce,
        formulaValues: this.formulaValues,
      });
    }
    const sheetLayouts = finalizedSheets.map((sheet) =>
      layoutSheet({
        layout: sheet.layout,
        tables: sheet.tables,
        blocks: sheet.blocks,
        columnWidth: streamColumnWidth,
      }),
    );
    finalizedSheets.forEach((sheet, index) => {
      assertSheetFitsExcel(sheet.name, [
        ...sheetLayouts[index]!.tables,
        ...sheetLayouts[index]!.blocks,
      ]);
    });
    // Dropdown lists are known from the schema, so they are registered before any part is written.
    const lookupLists = createLookupListRegistry();
    lookupLists.resolve(
      finalizedSheets.flatMap((sheet) => sheet.tables.flatMap((table) => table.dataValidations)),
    );
    const rawSheetNames = finalizedSheets.map((sheet) => sheet.name);
    // The lookup sheet comes last, so the index of every other sheet stays the same.
    const worksheetNames = buildWorksheetNames([
      ...rawSheetNames,
      ...(lookupLists.hasLists() ? [LOOKUP_LIST_SHEET_NAME] : []),
    ]);
    const objects = resolveStreamWorkbookObjects(
      finalizedSheets.map((sheet) => ({ ...sheet, columnWidth: streamColumnWidth })),
      worksheetNames,
      this.styles,
    );
    // Tables read by other tables, placed, for the placeholders of the tables that read them.
    const readsTables =
      blocksReadTables ||
      finalizedSheets.some((sheet) => sheet.tables.some((table) => table.crossTables));
    // KPI formulas of blocks fill their ranges with it.
    let resolveBlockFormula = (formula: string) => formula;
    const resolveTables = (() => {
      if (!readsTables) return (xml: string) => xml;
      const locations = locateTables(sheetLayouts, worksheetNames);
      const byKey = new Map<number, StreamTableFinalization>();
      for (const sheet of finalizedSheets) {
        for (const table of sheet.tables) {
          if (table.boundKey !== undefined) byKey.set(table.boundKey, table);
        }
      }
      const nonce = this.crossTables.nonce;
      const locate = (key: number) => locations.get(byKey.get(key)!)!;
      // Each table that reads others fills its formulas as its rows are written.
      const resolveFormula = createCrossTableFormulaResolver(nonce, locate);
      resolveBlockFormula = (formula) => resolveFormula(formula);
      for (const sheet of finalizedSheets) {
        for (const table of sheet.tables) {
          if (table.crossTables) table.resolveTables = resolveFormula;
        }
      }
      return (xml: string) => resolveCrossTableXml(xml, nonce, locate);
    })();
    const chartsBySheet = objects.charts;
    const pivotParts: StreamWorksheetPart[] = [];
    let pivotCount = 0;
    let chartIndex = 0;
    let worksheetIndex = 0;
    let tableIndex = 0;
    let drawingIndex = 0;
    let pictureIndex = 0;
    let noteCount = 0;
    const noteParts: StreamWorksheetPart[] = [];
    const shapeBlocks = createVmlShapeBlocks();

    for (const sheet of finalizedSheets) {
      worksheetIndex += 1;
      const sheetLayout = sheetLayouts[worksheetIndex - 1]!;
      const positionedTables = sheetLayout.tables;
      assertSubRowGroupsOwnTheirRows(
        worksheetNames[worksheetIndex - 1] ?? sheet.name,
        positionedTables,
        (table) => table.tableId,
        (table) =>
          table.rowGroups
            ? "groups its rows (groupBy)"
            : table.subRowGroups !== undefined && "groups its sub-rows",
        sheetLayout.blocks,
      );
      // Block text is written inline, like table headers.
      const renderedBlocks = renderSheetBlocks({
        blocks: sheetLayout.blocks,
        resolveFormula: resolveBlockFormula,
        styles: this.styles,
        sharedStrings: tablelessSharedStrings,
        textOverflow: this.textOverflow,
      });
      const conditionalFormatting = buildPositionedConditionalFormatting(positionedTables);
      registerConditionalFormattingDifferentialStyles(
        positionedTables,
        conditionalFormatting,
        this.styles,
      );
      const worksheetTableParts = buildStreamWorksheetTableParts(
        positionedTables,
        tableIndex,
        this.textOverflow,
      );
      // Only the relationships are read from this, so the cell refs need no shifting.
      const worksheetHyperlinks = partitionWorksheetHyperlinks(
        positionedTables.flatMap((positioned) => positioned.table.hyperlinks),
      );
      const worksheetImages = [
        ...renderedBlocks.images,
        ...positionedTables.flatMap((positioned) =>
          positioned.table.images.map((image) => ({
            ...image,
            row:
              image.row +
              positioned.rowOffset +
              getStreamReportChrome(positioned.table).bodyRowOffset -
              1,
            column: image.column + positioned.columnOffset,
          })),
        ),
      ];
      const renderedPivots = objects.pivots[worksheetIndex - 1] ?? [];
      const sheetPivots = renderedPivots.map((pivot, offset) => {
        pivotCount += 1;
        pivotParts.push(
          {
            path: `xl/pivotCache/pivotCacheDefinition${pivot.cacheIndex}.xml`,
            source: pivot.cacheXml,
          },
          { path: `xl/pivotTables/pivotTable${pivot.cacheIndex}.xml`, source: pivot.tableXml },
          {
            path: `xl/pivotTables/_rels/pivotTable${pivot.cacheIndex}.xml.rels`,
            source: writePivotTableRelationshipsXml(pivot.cacheIndex),
          },
        );
        return {
          relId: `rIdPivot${offset + 1}`,
          target: `../pivotTables/pivotTable${pivot.cacheIndex}.xml`,
        };
      });
      const sheetCharts = (chartsBySheet[worksheetIndex - 1] ?? []).map((chart) => {
        chartIndex += 1;
        const chartPath = `xl/charts/chart${chartIndex}.xml`;
        chartParts.push({ path: chartPath, source: writeChartXml(chart) });
        return { name: `Chart ${chartIndex}`, chartPath, anchor: chart.anchor };
      });
      const drawing =
        worksheetImages.length > 0 || sheetCharts.length > 0
          ? createWorksheetDrawingPart({
              drawingIndex: drawingIndex + 1,
              imageStartIndex: pictureIndex + 1,
              images: worksheetImages,
              mediaRegistry,
              charts: sheetCharts,
            })
          : undefined;

      const headerNotes = positionedTables.flatMap((positioned) =>
        positionHeaderNotes({
          columns: positioned.table.columns,
          headerRow:
            positioned.rowOffset + getStreamReportChrome(positioned.table).leafHeaderRowOffset,
          columnOffset: positioned.columnOffset,
          authors: this.noteAuthors,
          textOverflow: this.textOverflow,
        }),
      );
      const spooledNotes = positionedTables.flatMap((positioned) =>
        positioned.table.noteSpool
          ? [
              {
                spool: positioned.table.noteSpool,
                rowOffset:
                  positioned.rowOffset + getStreamReportChrome(positioned.table).bodyRowOffset - 1,
                columnOffset: positioned.columnOffset,
              },
            ]
          : [],
      );
      const noteIndex =
        headerNotes.length > 0 || spooledNotes.length > 0 ? (noteCount += 1) : undefined;
      if (noteIndex) {
        noteParts.push(
          {
            path: `xl/comments${noteIndex}.xml`,
            source: streamCommentsXml(headerNotes, spooledNotes, this.noteAuthors),
          },
          {
            path: `xl/drawings/vmlDrawing${noteIndex}.vml`,
            source: streamVmlDrawingXml(
              shapeBlocks.allocate(
                headerNotes.length +
                  positionedTables.reduce((sum, positioned) => sum + positioned.table.noteCount, 0),
              ),
              headerNotes,
              spooledNotes,
            ),
          },
        );
      }

      const worksheetName = worksheetNames[worksheetIndex - 1] ?? `Sheet ${worksheetIndex}`;
      workbookSheetDefs.push({ name: worksheetName, state: sheet.state });
      const printTitles = buildPrintTitlesDefinedName({
        sheetIndex: worksheetIndex - 1,
        worksheetName,
        print: sheet.print,
        positionedTables,
        positionedBlocks: sheetLayout.blocks,
      });
      const printArea = buildPrintAreaDefinedName({
        sheetIndex: worksheetIndex - 1,
        worksheetName,
        print: sheet.print,
        targets: printTargets(positionedTables, (table) => table.tableId, sheetLayout.blocks),
      });
      if (printArea) definedNames.push(printArea);
      if (printTitles) definedNames.push(printTitles);
      const worksheetSource = createStreamWorksheetSource(
        sheet,
        worksheetName,
        positionedTables,
        worksheetTableParts,
        conditionalFormatting,
        this.styles,
        futureFunctions,
        drawing?.relId,
        withBlockExtras(mergePivotExtras(renderedPivots), renderedBlocks),
        this.textOverflow,
        noteIndex !== undefined,
        sheetLayout.blocks,
      );
      worksheetParts.push({
        path: `xl/worksheets/sheet${worksheetIndex}.xml`,
        source: worksheetSource,
      });

      if (
        worksheetTableParts.length > 0 ||
        drawing ||
        sheetPivots.length > 0 ||
        worksheetHyperlinks.externalRelationships.length > 0 ||
        noteIndex
      ) {
        worksheetRelationshipParts.push({
          path: `xl/worksheets/_rels/sheet${worksheetIndex}.xml.rels`,
          source: writeStreamWorksheetRelationshipsXml(
            worksheetTableParts,
            worksheetHyperlinks.externalRelationships,
            drawing,
            sheetPivots,
            noteIndex,
          ),
        });
      }
      tableParts.push(
        ...worksheetTableParts.map((part) => ({
          path: part.path,
          source: collectingFutureFunctionNames(resolveTables(part.xml), futureFunctions),
        })),
      );
      if (drawing) {
        drawingIndex += 1;
        pictureIndex += worksheetImages.length;
        drawingParts.push(
          { path: drawing.path, source: drawing.xml },
          { path: drawing.relsPath, source: drawing.relationshipsXml },
        );
        mediaParts.push(
          ...drawing.mediaParts.map((part) => ({
            path: part.path,
            source: part.data,
            mediaType: part.mediaType,
          })),
        );
      }

      tableIndex += worksheetTableParts.length;
    }

    if (lookupLists.hasLists()) {
      const lookupSheetName = worksheetNames[finalizedSheets.length]!;
      workbookSheetDefs.push({ name: lookupSheetName, state: "veryHidden" });
      definedNames.push(...lookupLists.definedNames(lookupSheetName));
      worksheetParts.push({
        path: `xl/worksheets/sheet${finalizedSheets.length + 1}.xml`,
        source: lookupLists.worksheetXml(this.textOverflow),
      });
    }

    const hasFeaturePropertyBag = this.styles.hasFeaturePropertyBag();
    const protection = this.protection;
    async function* workbookXml() {
      yield encodeXml(
        writeWorkbookXml({
          sheets: workbookSheetDefs,
          protection,
          definedNames: [...futureFunctionDefinedNames(futureFunctions), ...definedNames],
          pivotCount,
        }),
      );
    }
    const parts = [
      {
        path: "xl/styles.xml",
        source: this.styles.toXml(),
      },
      ...(this.sharedStrings.count() > 0
        ? [
            {
              path: "xl/sharedStrings.xml",
              source: encodeXmlChunks(writeSharedStringsXmlChunks(this.sharedStrings)),
            },
          ]
        : []),
      ...(hasFeaturePropertyBag
        ? [
            {
              path: FEATURE_PROPERTY_BAG_PATH,
              source: writeFeaturePropertyBagXml(),
            },
          ]
        : []),
      ...worksheetParts,
      ...worksheetRelationshipParts,
      ...tableParts,
      ...drawingParts,
      ...chartParts,
      ...pivotParts,
      ...noteParts,
      ...mediaParts,
      // Last: it lists the newer functions the worksheets call, known once they are written.
      { path: "xl/workbook.xml", source: workbookXml() },
    ];

    await writeXlsxPackageToSink(
      parts,
      {
        worksheetCount: worksheetParts.length,
        hasSharedStrings: this.sharedStrings.count() > 0,
        tableCount: tableIndex,
        drawingCount: drawingIndex,
        chartCount: chartIndex,
        pivotCount,
        commentCount: noteCount,
        hasFeaturePropertyBag,
        mediaTypes: mediaParts.map((part) => part.mediaType),
        documentProperties: serializeDocumentProperties(this.properties),
      },
      targetSink,
    );
    await targetSink.close();
  }

  async dispose() {
    await this.release();
  }

  private async release() {
    if (!this.disposePromise) {
      this.disposed = true;
      this.disposePromise = Promise.allSettled(this.sheets.map((sheet) => sheet.dispose())).then(
        async (results) => {
          // Spool files go away even when closing a table failed.
          await this.spoolFactory.dispose?.();
          for (const result of results) {
            if (result.status === "rejected") {
              throw result.reason;
            }
          }
        },
      );
    }

    await this.disposePromise;
  }
}

function encodeXml(value: string) {
  return encodeUtf8(value);
}

async function* encodeXmlChunks(chunks: Iterable<string>) {
  for (const chunk of chunks) yield encodeXml(chunk);
}

function buildStreamWorksheetTableParts(
  positionedTables: PositionedTable<StreamTableFinalization>[],
  startingTableIndex: number,
  textOverflow?: TextOverflowPolicy,
): WorksheetTablePart[] {
  const parts: WorksheetTablePart[] = [];
  let worksheetTableIndex = 0;

  positionedTables.forEach((positioned) => {
    if (!positioned.table.excelTable) {
      return;
    }

    worksheetTableIndex += 1;
    const tableIndex = startingTableIndex + worksheetTableIndex;

    parts.push({
      id: `table${tableIndex}`,
      relId: `rIdTable${worksheetTableIndex}`,
      path: `xl/tables/table${tableIndex}.xml`,
      xml: writeExcelTableXml({
        tableId: tableIndex,
        displayName: positioned.table.excelTable.name,
        reference: {
          startRow: positioned.rowOffset,
          endRow:
            positioned.rowOffset +
            tableBodyRowCount(positioned.table, positioned.table.committedPhysicalRows),
          startCol: positioned.columnOffset,
          endCol: positioned.columnOffset + positioned.width - 1,
        },
        columns: positioned.table.columns.map((column) => ({
          id: column.id,
          headerLabel: column.headerLabel,
        })),
        options: positioned.table.excelTable,
        textOverflow,
      }),
    });
  });

  return parts;
}

function createStreamWorksheetSource(
  sheet: StreamSheetFinalization,
  worksheetName: string,
  positionedTables: PositionedTable<StreamTableFinalization>[],
  tableParts: WorksheetTablePart[],
  conditionalFormatting: ReturnType<typeof buildPositionedConditionalFormatting>,
  styles: StylesCollector,
  futureFunctions: Set<string>,
  drawingRelId?: string,
  extras?: WorksheetExtras,
  textOverflow?: TextOverflowPolicy,
  hasNotes = false,
  positionedBlocks: readonly PositionedBlock[] = [],
): ZipEntrySource {
  // Merge body future functions recorded during commit so we never scan megabytes of spooled XML.
  for (const positioned of positionedTables) {
    for (const name of positioned.table.bodyFutureFunctions) futureFunctions.add(name);
  }

  const merges = positionedTables.flatMap((positioned) => {
    const chrome = getStreamReportChrome(positioned.table);
    return [
      ...(chrome.titleMerge
        ? [
            {
              startRow: positioned.rowOffset + chrome.titleMerge.startRow,
              endRow: positioned.rowOffset + chrome.titleMerge.endRow,
              startCol: positioned.columnOffset + chrome.titleMerge.startCol,
              endCol: positioned.columnOffset + chrome.titleMerge.endCol,
            },
          ]
        : []),
      ...chrome.groupHeaderMerges.map((merge) => ({
        startRow: positioned.rowOffset + merge.startRow,
        endRow: positioned.rowOffset + merge.endRow,
        startCol: positioned.columnOffset + merge.startCol,
        endCol: positioned.columnOffset + merge.endCol,
      })),
      ...positionTableMerges(positioned),
    ];
  });
  merges.push(...(extras?.merges ?? []));
  const autoFilteredTables = positionedTables.filter((positioned) => positioned.table.autoFilter);
  const filtered = autoFilteredTables.length === 1 ? autoFilteredTables[0]! : undefined;
  const filteredChrome = filtered ? getStreamReportChrome(filtered.table) : undefined;
  const autoFilter =
    filtered && filteredChrome
      ? writeWorksheetAutoFilter({
          startRow: filtered.rowOffset + filteredChrome.autoFilterRowOffset,
          // The header row through the last body row: summary rows stay out of the filter and its
          // sort.
          endRow:
            filtered.rowOffset +
            filteredChrome.bodyRowOffset +
            filtered.table.committedPhysicalRows -
            1,
          startCol: filtered.columnOffset,
          endCol: filtered.columnOffset + filtered.width - 1,
        })
      : "";
  const tablesLastRow = positionedTables.reduce(
    (max, positioned) => Math.max(max, positioned.rowOffset + positioned.height),
    1,
  );
  const lastRow = Math.max(tablesLastRow, (extras?.lastRow ?? 0) + 1);
  const lastColIndex = positionedTables.reduce(
    (max, positioned) => Math.max(max, positioned.columnOffset + positioned.width - 1),
    extras?.lastCol ?? 0,
  );
  const lastCol = toWorksheetCol(lastColIndex);
  const rowMap = new Map<number, string[]>();
  const rowHeights = new Map<number, number>();
  const groupsRows = positionedTables.some(
    (positioned) => positioned.table.subRowGroups || positioned.table.rowGroups,
  );
  const outlineDepth = Math.max(
    0,
    ...positionedTables.map(({ table }) =>
      table.rowGroups
        ? rowGroupOutlineDepth(table.rowGroups.length, table.subRowGroups !== undefined)
        : table.subRowGroups
          ? 1
          : 0,
    ),
  );
  const rowBreaks = resolvePrintRowBreaks({
    worksheetName,
    print: sheet.print,
    targets: printTargets(positionedTables, (table) => table.tableId, positionedBlocks),
    groupBreaks: positionedTables.flatMap((positioned) =>
      (positioned.table.rowGroupPageBreaks ?? []).map(
        (row) => positioned.rowOffset + getStreamReportChrome(positioned.table).bodyRowOffset + row,
      ),
    ),
  });
  const orderedTables = [...positionedTables].sort(
    (left, right) => left.rowOffset - right.rowOffset,
  );
  // Extra cells (pivots, blocks) are written before the first table or after the last one, so
  // body rows can stream from the spool only when no extra row falls between those.
  const tablesFirstRow = Math.min(...positionedTables.map((positioned) => positioned.rowOffset));
  const extrasOutsideTables =
    !extras ||
    [...extras.cells.keys()].every((row) => row < tablesFirstRow || row >= tablesLastRow);
  const streamRows =
    extrasOutsideTables &&
    orderedTables.every(
      (positioned, index) =>
        index === 0 ||
        orderedTables[index - 1]!.rowOffset + orderedTables[index - 1]!.height <=
          positioned.rowOffset,
    );
  const dataValidations = positionedTables.flatMap((positioned) =>
    positioned.table.dataValidations.map((block) => {
      const ref = shiftWorksheetRange(
        block.ref,
        positioned.rowOffset + getStreamReportChrome(positioned.table).bodyRowOffset - 1,
        positioned.columnOffset,
      );
      const fill = (formula: string | undefined) =>
        formula !== undefined && positioned.table.resolveTables
          ? positioned.table.resolveTables(formula, "validation")
          : formula;
      return {
        ...block,
        ref,
        formula1: fill(resolveRelativeRefs(block.formula1, ref, positioned.columnOffset)),
        formula2: fill(resolveRelativeRefs(block.formula2, ref, positioned.columnOffset)),
      };
    }),
  );
  const hyperlinks = partitionWorksheetHyperlinks(
    positionedTables.flatMap((positioned) =>
      positioned.table.hyperlinks.map((hyperlink) => ({
        ...hyperlink,
        ref: shiftWorksheetRef(
          hyperlink.ref,
          positioned.rowOffset + getStreamReportChrome(positioned.table).bodyRowOffset - 1,
          positioned.columnOffset,
        ),
      })),
    ),
  );
  const sparklineGroups = positionedTables.flatMap((positioned) =>
    buildWorksheetSparklineGroups({
      columns: positioned.table.columns,
      rowStart: positioned.rowOffset + getStreamReportChrome(positioned.table).bodyRowOffset,
      rowEnd:
        positioned.rowOffset +
        getStreamReportChrome(positioned.table).bodyRowOffset +
        positioned.table.committedPhysicalRows -
        1,
      ...(positioned.table.recordRowRanges
        ? {
            rowRanges: positioned.table.recordRowRanges.map(
              ([start, end]) =>
                [
                  positioned.rowOffset +
                    getStreamReportChrome(positioned.table).bodyRowOffset +
                    start -
                    1,
                  positioned.rowOffset +
                    getStreamReportChrome(positioned.table).bodyRowOffset +
                    end -
                    1,
                ] as const,
            ),
          }
        : {}),
      columnOffset: positioned.columnOffset,
      sheetName: worksheetName,
      defaults: positioned.table.defaults?.sparkline,
    }),
  );

  const header =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet${writeWorksheetRootAttributes(sparklineGroups.length > 0)}>` +
    writeWorksheetProperties({
      tabColor: sheet.view?.tabColor,
      print: sheet.print,
      outline: groupsRows ? { summaryBelow: false } : undefined,
    }) +
    `${xmlSelfClosing("dimension", { ref: `A1:${lastCol}${lastRow}` })}` +
    `${writeWorksheetViews(resolveSheetViewFreezePane(sheet.view, positionedTables))}` +
    writeWorksheetFormatProperties(outlineDepth) +
    `${writeStreamColumns(positionedTables, extras)}` +
    `<sheetData>`;

  function worksheetTail() {
    const ignoredErrors = positionedTables.flatMap((positioned) =>
      numericTextRanges({
        columns: positioned.table.planner.columns,
        numericTextColumns: positioned.table.planner.stats.numericTextColumns,
        bodyStartRow: positioned.rowOffset + getStreamReportChrome(positioned.table).bodyRowOffset,
        bodyRowCount: positioned.table.planner.rows.length,
        columnOffset: positioned.columnOffset,
        ...(positioned.table.recordRowRanges
          ? { recordRanges: positioned.table.recordRowRanges }
          : {}),
      }),
    );
    return `</sheetData>${writeWorksheetProtection(sheet.protection)}${autoFilter}${writeWorksheetMerges(merges)}${writeWorksheetConditionalFormatting(conditionalFormatting, styles, worksheetName)}${writeWorksheetDataValidations(dataValidations)}${writeWorksheetHyperlinks(hyperlinks.worksheetHyperlinks)}${writeWorksheetPrintSetup(sheet.print)}${writeWorksheetRowBreaks(rowBreaks)}${writeWorksheetIgnoredErrors(ignoredErrors)}${writeWorksheetDrawing(drawingRelId)}${writeWorksheetLegacyDrawing(hasNotes)}${writeWorksheetTableParts(tableParts)}${writeWorksheetSparklines(sparklineGroups, writeWorksheetConditionalFormattingExtension(conditionalFormatting, worksheetName))}</worksheet>`;
  }

  function inPlace(positioned: PositionedStreamTable) {
    return (
      positioned.rowOffset === 0 && positioned.columnOffset === 0 && !positioned.table.resolveTables
    );
  }
  function encodePart(xml: string) {
    collectFutureFunctionNames(xml, futureFunctions);
    return encodeXml(xml);
  }
  const single = positionedTables.length === 1 ? positionedTables[0] : undefined;
  if (
    single &&
    !extras &&
    inPlace(single) &&
    single.table.spool instanceof CompressedSheetSpool &&
    single.table.spool.compressed
  ) {
    const renderRows = () =>
      [...rowMap.keys()]
        .sort((left, right) => left - right)
        .map((index) => createWorksheetRowNode(index, sortWorksheetCells(rowMap.get(index)!)))
        .join("");
    appendTableHeaderRows(rowMap, single, styles, textOverflow);
    const prefix = encodePart(header + renderRows());
    rowMap.clear();
    appendTableTrailerRows(rowMap, single, conditionalFormatting, textOverflow);
    const suffix = encodePart(renderRows() + worksheetTail());
    rowMap.clear();
    return single.table.spool.entry(prefix, suffix);
  }
  return (async function* () {
    yield encodePart(header);
    if (streamRows) {
      const appendExtras = (keep: (row: number) => boolean) => {
        for (const [rowIndex, cells] of extras?.cells ?? []) {
          if (keep(rowIndex)) appendCells(rowMap, rowIndex, cells);
        }
        for (const [rowIndex, height] of extras?.rowHeights ?? []) {
          if (keep(rowIndex)) rowHeights.set(rowIndex, height);
        }
      };
      appendExtras((row) => row < tablesFirstRow);
      yield* flushWorksheetRows(rowMap, rowHeights, futureFunctions);
      for (const positioned of orderedTables) {
        appendTableHeaderRows(rowMap, positioned, styles, textOverflow);
        yield* flushWorksheetRows(rowMap, rowHeights, futureFunctions);
        if (inPlace(positioned)) {
          yield* positioned.table.spool.read();
        } else {
          for await (const rows of readShiftedTableRows(positioned)) {
            if (positioned.table.resolveTables) collectFutureFunctionNames(rows, futureFunctions);
            yield encodeXml(rows);
          }
        }
        appendTableTrailerRows(rowMap, positioned, conditionalFormatting, textOverflow);
        yield* flushWorksheetRows(rowMap, rowHeights, futureFunctions);
      }

      appendExtras((row) => row >= tablesFirstRow);
      yield* flushWorksheetRows(rowMap, rowHeights, futureFunctions);
    } else {
      yield* mergeWorksheetRows(
        positionedTables,
        conditionalFormatting,
        styles,
        extras,
        textOverflow,
        futureFunctions,
      );
    }

    yield encodePart(worksheetTail());
  })();
}

type PositionedStreamTable = PositionedTable<StreamTableFinalization>;

/** Title, group header and column header rows of a table, at their sheet positions. */
function appendTableHeaderRows(
  rowMap: Map<number, string[]>,
  positioned: PositionedStreamTable,
  styles: StylesCollector,
  textOverflow?: TextOverflowPolicy,
) {
  const chrome = getStreamReportChrome(positioned.table);
  if (positioned.table.title) {
    appendCells(
      rowMap,
      positioned.rowOffset,
      Array.from({ length: positioned.width }, (_, titleColumnIndex) =>
        titleColumnIndex === 0
          ? isRichText(positioned.table.title)
            ? serializeRichTextCell(
                positioned.rowOffset,
                positioned.columnOffset,
                positioned.table.title,
                positioned.table.titleStyleIndex,
                textOverflow,
                styles.fontOfStyle(positioned.table.titleStyleIndex),
              )
            : serializeHeaderCellAt(
                positioned.rowOffset,
                positioned.columnOffset,
                positioned.table.title!,
                positioned.table.titleStyleIndex,
                textOverflow,
              )
          : serializeCell(
              positioned.rowOffset,
              positioned.columnOffset + titleColumnIndex,
              null,
              tablelessSharedStrings,
              positioned.table.titleStyleIndex,
            ),
      ),
    );
  }

  // Blank and styled, as in buffered mode, so ISBLANK and COUNTA read it the same way.
  chrome.groupHeaderPlaceholders.forEach((cell) => {
    appendCells(rowMap, positioned.rowOffset + cell.rowOffset, [
      serializeCell(
        positioned.rowOffset + cell.rowOffset,
        positioned.columnOffset + cell.columnOffset,
        null,
        tablelessSharedStrings,
        positioned.table.groupHeaderFillerStyleIndex,
      ),
    ]);
  });

  chrome.groupHeaderCells.forEach((cell) => {
    appendCells(rowMap, positioned.rowOffset + cell.rowOffset, [
      serializeHeaderCellAt(
        positioned.rowOffset + cell.rowOffset,
        positioned.columnOffset + cell.columnOffset,
        cell.value,
        positioned.table.groupHeaderStyleIndex,
        textOverflow,
      ),
    ]);
  });

  appendCells(
    rowMap,
    positioned.rowOffset + chrome.leafHeaderRowOffset,
    positioned.table.columns.map((column, columnIndex) =>
      serializeHeaderCellAt(
        positioned.rowOffset + chrome.leafHeaderRowOffset,
        positioned.columnOffset + columnIndex,
        column.headerLabel,
        positioned.table.headerStyleIndexes[columnIndex],
        textOverflow,
      ),
    ),
  );
}

/** Summary rows and the Excel table totals row, below the table body. */
function appendTableTrailerRows(
  rowMap: Map<number, string[]>,
  positioned: PositionedStreamTable,
  conditionalFormatting: ReturnType<typeof buildPositionedConditionalFormatting>,
  textOverflow?: TextOverflowPolicy,
) {
  const chrome = getStreamReportChrome(positioned.table);
  const summaryRows = groupSummaryRows(positioned.table.summaries);
  let logicalRows: Array<{ startRow: number; endRow: number }> | undefined;

  for (const [summaryRowIndex, summaryRow] of summaryRows.entries()) {
    const summaryRowNumber =
      positioned.rowOffset +
      chrome.bodyRowOffset +
      positioned.table.committedPhysicalRows +
      summaryRowIndex +
      1;
    const values = new Map(summaryRow.map((summary) => [summary.columnId, summary]));
    const summaryRowRefs = {
      row: summaryRowNumber - 1,
      column: (columnId: string) => {
        const index = positioned.table.columns.findIndex((candidate) => candidate.id === columnId);
        return index >= 0 && values.has(columnId) ? positioned.columnOffset + index : undefined;
      },
      value: (columnId: string): CellData | undefined =>
        summaryValueOf(columnId) as CellData | undefined,
    };
    const summaryValueOf = lazySummaryRow((columnId): SummaryResolvedValue | undefined => {
      const columnIndex = positioned.table.columns.findIndex(
        (candidate) => candidate.id === columnId,
      );
      const column = positioned.table.columns[columnIndex];
      const summary = values.get(columnId);
      if (!column || !summary) return undefined;
      return resolveSummaryValue({
        definition: column.summary?.[summary.summaryIndex]!,
        value: summary.value,
        owner: { columnId: column.id, summaryIndex: summary.summaryIndex },
        rangeStats: positioned.table.summaryRangeStatsByColumnId.has(column.id)
          ? () => positioned.table.summaryRangeStatsByColumnId.get(column.id)!
          : undefined,
        formulaContext: {
          startRow: positioned.rowOffset + chrome.bodyRowOffset,
          endRow:
            positioned.rowOffset +
            chrome.bodyRowOffset +
            positioned.table.committedPhysicalRows -
            1,
          column: positioned.columnOffset + columnIndex,
          ...(positioned.table.rowGroups
            ? {
                subtotal: {
                  rangeHasSubtotals: positioned.table.rowGroups.some((level) => level.subtotals),
                },
              }
            : positioned.table.autoFilter
              ? { subtotal: { rangeHasSubtotals: false, recordsOnly: true } }
              : {}),
          // Only row-aware summary formulas read this, once per table.
          get logicalRows() {
            return (logicalRows ??=
              positioned.table.logicalRows?.toRanges(
                positioned.rowOffset + chrome.bodyRowOffset,
                positioned.table.committedLogicalRows,
                positioned.table.committedPhysicalRows,
              ) ?? []);
          },
          summaryRow: summaryRowRefs,
          ...(positioned.table.crossTables ? { tables: positioned.table.crossTables } : {}),
        },
      });
    });

    appendCells(
      rowMap,
      summaryRowNumber - 1,
      positioned.table.columns.flatMap((column, columnIndex) => {
        const summary = values.get(column.id);
        if (!summary) {
          return [];
        }

        const summaryValue = summaryValueOf(column.id)!;
        const resolveTables = positioned.table.resolveTables;

        return [
          serializeSummaryCell(
            summaryRowNumber,
            positioned.columnOffset + columnIndex,
            resolveTables && isPlannedFormulaCell(summaryValue)
              ? formulaCell(resolveTables(summaryValue.formula), formulaCellResult(summaryValue))
              : summaryValue,
            getSummaryStyleIndex(positioned.table, summary),
            textOverflow,
          ),
        ];
      }),
    );

    summaryRow.forEach((summary) => {
      const columnIndex = positioned.table.columns.findIndex(
        (column) => column.id === summary.columnId,
      );
      if (columnIndex < 0 || !summary.conditionalFormatting) {
        return;
      }

      conditionalFormatting.push(
        ...materializeSummaryConditionalFormatting(
          summary.conditionalFormatting,
          toCellRef(summaryRowNumber - 1, positioned.columnOffset + columnIndex),
        ),
      );
    });
  }

  if (positioned.table.excelTable?.totalsRow) {
    const totalsRowIndex =
      positioned.rowOffset +
      tableBodyRowCount(positioned.table, positioned.table.committedPhysicalRows) +
      1;
    appendCells(
      rowMap,
      totalsRowIndex,
      positioned.table.columns.flatMap((column, columnIndex) => {
        const totalsRow = positioned.table.excelTable?.totalsRowColumns[columnIndex]?.totalsRow;
        if (!totalsRow) {
          return [];
        }

        const value =
          "label" in totalsRow
            ? totalsRow.label
            : formulaCell(
                serializeExcelTotalsRowFormula(
                  positioned.table.excelTable!.name,
                  positioned.table.excelTable!.totalsRowColumns[columnIndex]?.headerLabel ??
                    column.headerLabel,
                  totalsRow.function,
                )!,
                positioned.table.totalsRowValuesByColumnId.get(column.id),
              );

        return [
          serializeSummaryCell(
            totalsRowIndex + 1,
            positioned.columnOffset + columnIndex,
            value,
            column.totalsStyleIndex,
            textOverflow,
          ),
        ];
      }),
    );
  }
}

function writeWorksheetRootAttributes(hasSparklines: boolean) {
  return Object.entries({
    xmlns: "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
    "xmlns:r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
    ...worksheetSparklineNamespaceAttributes(hasSparklines),
  })
    .map(([key, value]) => ` ${key}="${value}"`)
    .join("");
}

function writeStreamWorksheetRelationshipsXml(
  tableParts: WorksheetTablePart[],
  hyperlinks: Array<{ relId: string; target: string }>,
  drawing?: WorksheetDrawingPart,
  pivots: Array<{ relId: string; target: string }> = [],
  noteIndex?: number,
) {
  if (hyperlinks.length === 0 && !drawing && pivots.length === 0 && !noteIndex) {
    return writeWorksheetRelationshipsXml(tableParts);
  }

  return xmlDocument(
    "Relationships",
    {
      xmlns: "http://schemas.openxmlformats.org/package/2006/relationships",
    },
    [
      ...tableParts.map((part) =>
        xmlSelfClosing("Relationship", {
          Id: part.relId,
          Type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/table",
          Target: `../tables/${part.path.split("/").pop()}`,
        }),
      ),
      ...(drawing
        ? [
            writeWorksheetDrawingRelationship({
              relId: drawing.relId,
              drawingPath: drawing.path,
            }),
          ]
        : []),
      ...pivots.map((pivot) =>
        xmlSelfClosing("Relationship", {
          Id: pivot.relId,
          Type: PIVOT_TABLE_RELATIONSHIP,
          Target: pivot.target,
        }),
      ),
      ...hyperlinks.map((hyperlink) =>
        xmlSelfClosing("Relationship", {
          Id: hyperlink.relId,
          Type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink",
          Target: hyperlink.target,
          TargetMode: "External",
        }),
      ),
      ...(noteIndex ? writeNoteRelationships(noteIndex) : []),
    ],
  );
}

/** One spooled note per line: `[row, column, authorId, text]`, relative to the table body. */
function serializeSpooledNote(note: WorksheetNote) {
  return `${JSON.stringify([note.row, note.column, note.authorId, note.text])}\n`;
}

interface SpooledNoteSource {
  spool: StreamSheetSpool;
  rowOffset: number;
  columnOffset: number;
}

async function* readSpooledNotes(source: SpooledNoteSource): AsyncIterable<WorksheetNote> {
  const decoder = new TextDecoder();
  let pending = "";
  const parse = (line: string): WorksheetNote => {
    const [row, column, authorId, text] = JSON.parse(line) as [number, number, number, string];
    return { row: row + source.rowOffset, column: column + source.columnOffset, authorId, text };
  };

  for await (const chunk of source.spool.read()) {
    pending += decoder.decode(chunk, { stream: true });
    const lines = pending.split("\n");
    pending = lines.pop() ?? "";
    for (const line of lines) if (line) yield parse(line);
  }
  pending += decoder.decode();
  if (pending) yield parse(pending);
}

/** A sheet's comments part, read from its notes' spools: only the authors stay in memory. */
async function* streamCommentsXml(
  headerNotes: WorksheetNote[],
  sources: SpooledNoteSource[],
  authors: NoteAuthors,
): AsyncIterable<Uint8Array> {
  const names = authors.names();
  let pending = writeCommentsStart(names);
  for (const note of headerNotes) pending += writeComment(note, names.length);
  for (const source of sources) {
    for await (const note of readSpooledNotes(source)) {
      pending += writeComment(note, names.length);
      if (pending.length >= ROW_CHUNK_CHARACTERS) {
        yield encodeXml(pending);
        pending = "";
      }
    }
  }
  yield encodeXml(pending + COMMENTS_END);
}

/** The VML drawing of a sheet's notes, read from the same spools as its comments part. */
async function* streamVmlDrawingXml(
  blocks: VmlShapeBlocks,
  headerNotes: WorksheetNote[],
  sources: SpooledNoteSource[],
): AsyncIterable<Uint8Array> {
  let shapeId = firstVmlShapeId(blocks);
  let pending = writeVmlDrawingStart(blocks);
  for (const note of headerNotes) pending += writeVmlNoteShape(shapeId++, note);
  for (const source of sources) {
    for await (const note of readSpooledNotes(source)) {
      pending += writeVmlNoteShape(shapeId++, note);
      if (pending.length >= ROW_CHUNK_CHARACTERS) {
        yield encodeXml(pending);
        pending = "";
      }
    }
  }
  yield encodeXml(pending + VML_DRAWING_END);
}

function getStreamReportChrome(table: StreamTableFinalization) {
  return table.excelTable
    ? {
        titleRowCount: 0,
        groupHeaderDepth: 0,
        leafHeaderRowOffset: 0,
        headerHeight: 1,
        bodyRowOffset: 1,
        autoFilterRowOffset: 0,
        groupHeaderCells: [] as Array<{
          rowOffset: number;
          columnOffset: number;
          value: string;
          colSpan: number;
        }>,
        groupHeaderPlaceholders: [] as Array<{
          rowOffset: number;
          columnOffset: number;
        }>,
        groupHeaderMerges: [] as Array<{
          startRow: number;
          endRow: number;
          startCol: number;
          endCol: number;
        }>,
        titleMerge: undefined,
      }
    : buildReportChrome({
        columns: table.planner.columns.map((column) => ({ groupPath: column.groupPath })),
        title: table.title,
        render: table.render,
      });
}

function serializeHeaderCellAt(
  rowIndex: number,
  columnIndex: number,
  value: string,
  styleIndex?: number,
  textOverflow?: TextOverflowPolicy,
) {
  return serializeInlineStringCell(
    rowIndex,
    columnIndex,
    value,
    styleIndex,
    undefined,
    textOverflow,
  );
}

function serializeSummaryCell(
  rowNumber: number,
  columnIndex: number,
  value: SummaryResolvedValue,
  styleIndex?: number,
  textOverflow?: TextOverflowPolicy,
) {
  // Summary text is written inline: the empty table below takes no strings. A bigint too large
  // for a number becomes text in serializeCell, so it is written inline too.
  return serializeCell(
    rowNumber - 1,
    columnIndex,
    value,
    tablelessSharedStrings,
    styleIndex,
    undefined,
    textOverflow,
  );
}

/** Width of a streamed table's column, as the sheet writes it. */
function streamColumnWidth(table: StreamTableFinalization, columnIndex: number) {
  return table.columns[columnIndex]!.width;
}

/** A sheet's pivot cells and block cells together, as the worksheet writer takes them. */
function withBlockExtras(
  pivots: WorksheetExtras | undefined,
  blocks: ReturnType<typeof renderSheetBlocks>,
): WorksheetExtras | undefined {
  if (blocks.lastRow < 0) return pivots;
  const cells = new Map(pivots?.cells);
  for (const [row, entries] of blocks.cells)
    cells.set(row, [...(cells.get(row) ?? []), ...entries]);
  // A logo row or the gap above KPI tiles has no cells, but still needs its height.
  for (const row of blocks.rowHeights.keys()) if (!cells.has(row)) cells.set(row, []);
  return {
    cells,
    columns: [...(pivots?.columns ?? []), ...blocks.columns],
    lastRow: Math.max(pivots?.lastRow ?? -1, blocks.lastRow),
    lastCol: Math.max(pivots?.lastCol ?? -1, blocks.lastCol),
    merges: [...(pivots?.merges ?? []), ...blocks.merges],
    rowHeights: blocks.rowHeights,
  };
}

/** Takes no strings, so every cell serialized with it writes its text inline. */
const tablelessSharedStrings: SharedStringsCollector = {
  add: () => -1,
  bumpReference() {},
  count: () => 0,
  references: () => 0,
  values: () => [],
  checkpoint: () => ({ values: 0, references: 0, characters: 0 }),
  rollback: () => {},
};

export type StreamStringMode = "auto" | "inline" | "shared";

/** Bounds of the `"auto"` table: past either, new strings are written inline. */
export const AUTO_SHARED_STRINGS_LIMITS = {
  maxUnique: 65_536,
  maxChars: 4 * 1024 * 1024,
} as const;

function createStreamSharedStrings(mode: StreamStringMode): SharedStringsCollector {
  switch (mode) {
    case "inline":
      return tablelessSharedStrings;
    case "shared":
      return createSharedStringsCollector();
    default:
      return createSharedStringsCollector(AUTO_SHARED_STRINGS_LIMITS);
  }
}

function getSummaryStyleIndex(table: StreamTableFinalization, target: PlannedSummaryCell) {
  const index = table.summaries.findIndex(
    (summary) =>
      summary.columnId === target.columnId && summary.summaryIndex === target.summaryIndex,
  );

  return index >= 0 ? table.summaryStyleIndexes[index] : undefined;
}

function writeStreamColumns(
  positionedTables: PositionedTable<StreamTableFinalization>[],
  extras?: WorksheetExtras,
) {
  const columns = new Map<number, number>();
  // A worksheet column is hidden only when every table that uses it hides it.
  const hidden = new Map<number, boolean>();
  for (const column of extras?.columns ?? []) {
    columns.set(column.index, column.width);
    hidden.set(column.index, false);
  }

  // A pivot below a table shares its columns: the wider one wins, so neither is cut off.
  positionedTables.forEach((positioned) => {
    positioned.table.columns.forEach((column, columnIndex) => {
      const index = positioned.columnOffset + columnIndex;
      columns.set(index, Math.max(columns.get(index) ?? 0, column.width));
      hidden.set(index, (hidden.get(index) ?? true) && column.hidden === true);
    });
  });

  return writeWorksheetColumns(
    [...columns.entries()]
      .sort(([left], [right]) => left - right)
      .map(([index, width]) => ({ index, width, hidden: hidden.get(index) })),
  );
}

/** Header, summary and pivot rows. Body rows come from the spool with their own attributes. */
function* flushWorksheetRows(
  rowMap: Map<number, string[]>,
  rowHeights: Map<number, number>,
  futureFunctions?: Set<string>,
) {
  for (const rowIndex of [...rowMap.keys()].sort((left, right) => left - right)) {
    const rowXml = createWorksheetRowNode(
      rowIndex,
      sortWorksheetCells(rowMap.get(rowIndex) ?? []),
      rowHeights.get(rowIndex),
    );
    if (futureFunctions) collectFutureFunctionNames(rowXml, futureFunctions);
    yield encodeXml(rowXml);
  }

  rowMap.clear();
  rowHeights.clear();
}

function splitCompleteWorksheetRows(content: string) {
  const lastCompleteRowEnd = content.lastIndexOf("</row>");
  if (lastCompleteRowEnd === -1) {
    return undefined;
  }

  const completeContent = content.slice(0, lastCompleteRowEnd + "</row>".length);
  return { completeContent, remainder: content.slice(completeContent.length) };
}

const WORKSHEET_ROW_OR_CELL_REF = /<(row|c) r="([A-Z]*)(\d+)"/g;

/**
 * Moves complete spooled `<row>` elements by a row and column offset. Rows and cells keep their
 * attribute order and their cells stay in column order, so only the references change. Grouped
 * sub-rows keep their outline attributes.
 */
function shiftWorksheetRowsXml(
  content: string,
  rowOffset: number,
  columnOffset: number,
  mapFormula?: (formula: string) => string,
) {
  if (rowOffset === 0 && columnOffset === 0) {
    return mapFormula ? shiftFormulaCellsInWorksheetXml(content, 0, 0, mapFormula) : content;
  }

  return shiftFormulaCellsInWorksheetXml(content, rowOffset, columnOffset, mapFormula).replace(
    WORKSHEET_ROW_OR_CELL_REF,
    (_match, tag: string, column: string, row: string) =>
      tag === "row"
        ? `<row r="${Number(row) + rowOffset}"`
        : `<c r="${toWorksheetCol(fromWorksheetCol(column) + columnOffset)}${Number(row) + rowOffset}"`,
  );
}

/** Reads a table's spool as complete rows of XML, already moved to the table's sheet position. */
async function* readShiftedTableRows(
  positioned: PositionedStreamTable,
  mapFormula = positioned.table.resolveTables,
): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let pendingRows = "";

  for await (const chunk of positioned.table.spool.read()) {
    pendingRows += decoder.decode(chunk, { stream: true });
    const split = splitCompleteWorksheetRows(pendingRows);
    if (!split) continue;
    pendingRows = split.remainder;
    yield shiftWorksheetRowsXml(
      split.completeContent,
      positioned.rowOffset,
      positioned.columnOffset,
      mapFormula,
    );
  }

  pendingRows += decoder.decode();
  const split = splitCompleteWorksheetRows(pendingRows);
  if (split) {
    pendingRows = split.remainder;
    yield shiftWorksheetRowsXml(
      split.completeContent,
      positioned.rowOffset,
      positioned.columnOffset,
      mapFormula,
    );
  }

  if (pendingRows.length > 0) {
    throw new Error("Stream spool ended with an incomplete worksheet row.");
  }
}

/** One table's share of a worksheet row: its cells, in column order, as one XML string. */
interface WorksheetRowPart {
  rowIndex: number;
  rowHeight?: number;
  outline?: WorksheetRowOutline;
  cells: string;
}

function parseWorksheetRows(content: string) {
  const rows: WorksheetRowPart[] = [];
  let position = 0;

  for (;;) {
    const start = content.indexOf("<row", position);
    if (start === -1) return rows;
    const openEnd = content.indexOf(">", start);
    const end = content.indexOf("</row>", openEnd);
    const open = content.slice(start, openEnd);
    const rowNumber = open.match(/\br="(\d+)"/)?.[1];
    if (openEnd === -1 || end === -1 || !rowNumber) {
      throw new Error("Stream spool holds a malformed worksheet row.");
    }
    const parsedHeight = Number(open.match(/\bht="([^"]+)"/)?.[1]);
    rows.push({
      rowIndex: Number(rowNumber) - 1,
      rowHeight: Number.isFinite(parsedHeight) ? parsedHeight : undefined,
      // Grouped sub-rows keep their outline when the row is written again with other tables' cells.
      outline: parseWorksheetRowOutline(open),
      cells: content.slice(openEnd + 1, end),
    });
    position = end + "</row>".length;
  }
}

function rowMapParts(rowMap: Map<number, string[]>): WorksheetRowPart[] {
  return [...rowMap.keys()]
    .sort((left, right) => left - right)
    .map((rowIndex) => ({ rowIndex, cells: sortWorksheetCells(rowMap.get(rowIndex)!).join("") }));
}

async function* tableRowParts(
  positioned: PositionedStreamTable,
  headerRows: Map<number, string[]>,
  trailerRows: Map<number, string[]>,
): AsyncGenerator<WorksheetRowPart[]> {
  yield rowMapParts(headerRows);
  for await (const rows of readShiftedTableRows(positioned)) {
    yield parseWorksheetRows(rows);
  }
  yield rowMapParts(trailerRows);
}

class WorksheetRowCursor {
  private batch: WorksheetRowPart[] = [];
  private position = 0;

  constructor(private readonly source: AsyncIterator<WorksheetRowPart[]>) {}

  async peek() {
    while (this.position >= this.batch.length) {
      const next = await this.source.next();
      if (next.done) return undefined;
      this.batch = next.value;
      this.position = 0;
    }
    return this.batch[this.position];
  }

  take() {
    this.position += 1;
  }
}

const WORKSHEET_CELL = /<c\b[^>]*\/>|<c\b[^>]*>.*?<\/c>/gs;

/**
 * Writes the rows of tables that share sheet rows, such as tables placed side by side. Each table's
 * spool is read in row order and the tables are merged one row at a time, so memory follows the
 * number of tables, not the number of rows. Tables never share columns, so a row's cells are the
 * tables' cells in column order. Pivot cells can land anywhere and replace a cell at the same ref.
 */
async function* mergeWorksheetRows(
  positionedTables: PositionedStreamTable[],
  conditionalFormatting: ReturnType<typeof buildPositionedConditionalFormatting>,
  styles: StylesCollector,
  extras: WorksheetExtras | undefined,
  textOverflow?: TextOverflowPolicy,
  futureFunctions?: Set<string>,
): AsyncGenerator<Uint8Array> {
  // Header and summary rows are built up front, in table order, as the summary conditional
  // formatting must keep its order.
  const sources = positionedTables.map((positioned) => {
    const headerRows = new Map<number, string[]>();
    const trailerRows = new Map<number, string[]>();
    appendTableHeaderRows(headerRows, positioned, styles, textOverflow);
    appendTableTrailerRows(trailerRows, positioned, conditionalFormatting, textOverflow);
    return { columnOffset: positioned.columnOffset, positioned, headerRows, trailerRows };
  });
  const cursors = sources
    .sort((left, right) => left.columnOffset - right.columnOffset)
    .map(
      (source) =>
        new WorksheetRowCursor(
          tableRowParts(source.positioned, source.headerRows, source.trailerRows),
        ),
    );
  const extraRowIndexes = [...(extras?.cells.keys() ?? [])].sort((left, right) => left - right);
  let extraPosition = 0;
  let pending = "";
  const parts: WorksheetRowPart[] = [];

  for (;;) {
    let rowIndex = extraRowIndexes[extraPosition] ?? Number.POSITIVE_INFINITY;
    for (const cursor of cursors) {
      const part = await cursor.peek();
      if (part && part.rowIndex < rowIndex) rowIndex = part.rowIndex;
    }
    if (rowIndex === Number.POSITIVE_INFINITY) break;

    parts.length = 0;
    let rowHeight: number | undefined;
    let outline: WorksheetRowOutline | undefined;
    for (const cursor of cursors) {
      const part = await cursor.peek();
      if (part?.rowIndex !== rowIndex) continue;
      parts.push(part);
      cursor.take();
      if (part.rowHeight !== undefined) rowHeight = Math.max(rowHeight ?? 0, part.rowHeight);
      outline ??= part.outline;
    }

    let cells: string | string[] = parts.map((part) => part.cells).join("");
    if (extraRowIndexes[extraPosition] === rowIndex) {
      extraPosition += 1;
      const extraHeight = extras!.rowHeights?.get(rowIndex);
      if (extraHeight !== undefined) rowHeight = Math.max(rowHeight ?? 0, extraHeight);
      const extraCells = extras!.cells.get(rowIndex)!;
      const rowCells = parts.length === 0 ? [...extraCells] : (cells.match(WORKSHEET_CELL) ?? []);
      if (parts.length > 0) upsertWorksheetCells(rowCells, extraCells);
      cells = sortWorksheetCells(rowCells);
    }

    pending += createWorksheetRowNode(
      rowIndex,
      typeof cells === "string" ? [cells] : cells,
      rowHeight,
      outline,
    );
    if (pending.length >= ROW_CHUNK_CHARACTERS) {
      if (futureFunctions) collectFutureFunctionNames(pending, futureFunctions);
      yield encodeXml(pending);
      pending = "";
    }
  }

  if (pending) {
    if (futureFunctions) collectFutureFunctionNames(pending, futureFunctions);
    yield encodeXml(pending);
  }
}

function appendCells(rowMap: Map<number, string[]>, rowIndex: number, cells: string[]) {
  const existing = rowMap.get(rowIndex);
  if (existing) {
    upsertWorksheetCells(existing, cells);
    return;
  }

  rowMap.set(rowIndex, [...cells]);
}
