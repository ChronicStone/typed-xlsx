import type { ChartPlan } from "../chart/types";
import type { BlockPlan } from "../block/plan";
import type { PivotPlan } from "../pivot/types";
import type {
  ExcelTableSchemaDefinition,
  ReportSchemaDefinition,
  ResolvedExcelTableTotalsRowDefinition,
  SchemaContext,
  SchemaDefinition,
  SchemaTextContext,
} from "../schema/builder";
import type { PlannerResult } from "../planner/rows";
import type { SpreadsheetTheme } from "../styles/theme";
import type { CellPadding } from "../styles/padding";
import type { TableCellPaddingPlan } from "../styles/defaults";
import type { SummaryResolvedValue } from "../summary/runtime";
import type { WorksheetConditionalFormattingBlock } from "../styles/conditional-runtime";
import type { CellStyle, ColorStyle } from "../styles/types";
import type { SheetPrintOptions, SheetVisibility } from "../print/types";
import type { SubRowGroups } from "../ooxml/worksheet-parts";
import type { AnyRowGroupLevel } from "../row-groups/types";
import type { TableNote } from "./internal/notes";
import type { WorksheetDataValidation } from "../validation/runtime";
import type { SparklineDefaults } from "../sparkline/types";
import type { ImageMediaType, ImageSize } from "../image/types";
import type { LazyRichText } from "../text";
import type { RichText } from "../rich-text";
import { escapeStructuredReferenceHeader } from "../formula/structured-reference";

export interface WorksheetHyperlink {
  ref: string;
  target: string;
  tooltip?: string;
}

export interface WorksheetImage {
  row: number;
  column: number;
  data: Uint8Array;
  mediaType: ImageMediaType;
  alt?: string;
  size: ImageSize;
  padding: {
    x?: number;
    y?: number;
  };
}

export interface TableSelection<TColumnId extends string = string> {
  include?: readonly TColumnId[];
  exclude?: readonly TColumnId[];
}

export type TableStylePreset =
  | "header.accent"
  | "header.inverse"
  | "summary.subtle"
  | "cell.input"
  | "cell.locked"
  | "cell.hidden";

export interface TableStyleDefault {
  preset?: TableStylePreset;
  style?: CellStyle;
}

export interface TableStyleDefaults {
  rowHeight?: number;
  /**
   * Space between a cell's text and its borders, as an Excel indent level on the side the value is
   * aligned to. Excel has no padding, so this is an indent. `0` turns it off. Wins over the theme.
   *
   * @defaultValue 1
   */
  cellPadding?: CellPadding;
  title?: CellStyle | TableStyleDefault;
  groupHeader?: CellStyle | TableStyleDefault;
  groupHeaderFiller?: CellStyle | TableStyleDefault;
  header?: CellStyle | TableStyleDefault;
  summary?: CellStyle | TableStyleDefault;
  /** Label rows of `groupBy` groups. */
  rowGroupHeader?: CellStyle | TableStyleDefault;
  /** Subtotal rows of `groupBy` groups. */
  rowGroupSubtotal?: CellStyle | TableStyleDefault;
  cells?: {
    base?: CellStyle | TableStyleDefault;
    hyperlink?: CellStyle | TableStyleDefault;
    unlocked?: CellStyle | TableStyleDefault;
    locked?: CellStyle | TableStyleDefault;
    hidden?: CellStyle | TableStyleDefault;
  };
  sparkline?: SparklineDefaults;
  /** Colors of data bars that set none. */
  dataBar?: { color?: string; negativeColor?: string; axisColor?: string };
  /** Colors of color scales that set none: low, middle and high. */
  colorScale?: { low?: string; mid?: string; high?: string };
}

export interface ReportTableRenderOptions {
  groupHeaders?: boolean;
}

export type ExcelTableStyle =
  | "TableStyleLight1"
  | "TableStyleLight2"
  | "TableStyleLight3"
  | "TableStyleLight4"
  | "TableStyleLight5"
  | "TableStyleLight6"
  | "TableStyleLight7"
  | "TableStyleLight8"
  | "TableStyleLight9"
  | "TableStyleLight10"
  | "TableStyleLight11"
  | "TableStyleLight12"
  | "TableStyleLight13"
  | "TableStyleLight14"
  | "TableStyleLight15"
  | "TableStyleLight16"
  | "TableStyleLight17"
  | "TableStyleLight18"
  | "TableStyleLight19"
  | "TableStyleLight20"
  | "TableStyleLight21"
  | "TableStyleMedium1"
  | "TableStyleMedium2"
  | "TableStyleMedium3"
  | "TableStyleMedium4"
  | "TableStyleMedium5"
  | "TableStyleMedium6"
  | "TableStyleMedium7"
  | "TableStyleMedium8"
  | "TableStyleMedium9"
  | "TableStyleMedium10"
  | "TableStyleMedium11"
  | "TableStyleMedium12"
  | "TableStyleMedium13"
  | "TableStyleMedium14"
  | "TableStyleMedium15"
  | "TableStyleMedium16"
  | "TableStyleMedium17"
  | "TableStyleMedium18"
  | "TableStyleMedium19"
  | "TableStyleMedium20"
  | "TableStyleMedium21"
  | "TableStyleMedium22"
  | "TableStyleMedium23"
  | "TableStyleMedium24"
  | "TableStyleMedium25"
  | "TableStyleMedium26"
  | "TableStyleMedium27"
  | "TableStyleMedium28"
  | "TableStyleDark1"
  | "TableStyleDark2"
  | "TableStyleDark3"
  | "TableStyleDark4"
  | "TableStyleDark5"
  | "TableStyleDark6"
  | "TableStyleDark7"
  | "TableStyleDark8"
  | "TableStyleDark9"
  | "TableStyleDark10"
  | "TableStyleDark11";

export interface ResolvedExcelTableOptions {
  name: string;
  style: ExcelTableStyle;
  autoFilter: boolean;
  totalsRow: boolean;
  totalsRowColumns: Array<{
    id: string;
    headerLabel: string;
    formula?: string;
    totalsRow?: ResolvedExcelTableTotalsRowDefinition;
  }>;
}

export function serializeExcelTotalsRowFormula(
  tableName: string,
  headerLabel: string,
  functionName: string,
) {
  // Qualified with the table name, as Excel stores it: LibreOffice reads an escaped header
  // (`'[`, `'#`) only in a qualified reference.
  const localColumnRef = `${tableName}[${escapeStructuredReferenceHeader(headerLabel)}]`;

  switch (functionName) {
    case "sum":
      return `SUBTOTAL(109,${localColumnRef})`;
    case "average":
      return `SUBTOTAL(101,${localColumnRef})`;
    case "count":
      return `SUBTOTAL(103,${localColumnRef})`;
    case "countNums":
      return `SUBTOTAL(102,${localColumnRef})`;
    case "min":
      return `SUBTOTAL(105,${localColumnRef})`;
    case "max":
      return `SUBTOTAL(104,${localColumnRef})`;
    case "stdDev":
      return `SUBTOTAL(107,${localColumnRef})`;
    case "var":
      return `SUBTOTAL(110,${localColumnRef})`;
    default:
      return undefined;
  }
}

export interface BufferedReportTableInput<
  T extends object,
  TSelectableId extends string = string,
  TSchemaContext extends SchemaContext = SchemaContext,
> {
  title?: LazyRichText<SchemaTextContext<TSchemaContext>>;
  schema: ReportSchemaDefinition<T, string, string, string, TSchemaContext, any, any>;
  rows: readonly T[];
  select?: TableSelection<TSelectableId>;
  context?: TSchemaContext;
  theme?: SpreadsheetTheme;
  autoFilter?: boolean;
  defaults?: TableStyleDefaults;
  render?: ReportTableRenderOptions;
  /**
   * Groups each record's sub-rows (from an accessor that returns an array) under its first row, so
   * readers can fold them with Excel's outline buttons. `{ collapsed: true }` writes them folded.
   */
  groupSubRows?: boolean | { collapsed?: boolean };
  /**
   * Groups the records by the value of a column, one entry per level (at most 7). Each group gets a
   * label row and, with `subtotals`, subtotal rows, and folds with Excel's outline buttons.
   */
  groupBy?: readonly AnyRowGroupLevel[];
}

export interface BufferedExcelTableInput<
  T extends object,
  TSelectableId extends string = string,
  TSchemaContext extends SchemaContext = SchemaContext,
> {
  schema: ExcelTableSchemaDefinition<T, string, string, string, TSchemaContext, any, any>;
  rows: readonly T[];
  select?: TableSelection<TSelectableId>;
  context?: TSchemaContext;
  theme?: SpreadsheetTheme;
  name?: string;
  style?: ExcelTableStyle;
  autoFilter?: boolean;
  totalsRow?: boolean;
  defaults?: TableStyleDefaults;
}

export type BufferedTableInput<
  T extends object,
  TSelectableId extends string = string,
  TSchemaContext extends SchemaContext = SchemaContext,
> =
  | BufferedReportTableInput<T, TSelectableId, TSchemaContext>
  | BufferedExcelTableInput<T, TSelectableId, TSchemaContext>;

export interface FreezePane {
  /**
   * Rows kept in view at the top. `"header"` keeps every row down to the header row of the sheet's
   * first table (its title and group header rows included), so a titled table freezes below its
   * header rather than below its title.
   */
  rows?: number | "header";
  columns?: number;
}

export interface SheetLayoutOptions {
  tablesPerRow?: number;
  tableColumnGap?: number;
  tableRowGap?: number;
}

export interface SheetViewOptions {
  rightToLeft?: boolean;
  freezePane?: FreezePane;
  /** Shows the cell gridlines on screen. @defaultValue true */
  showGridLines?: boolean;
  /** Zoom in percent, from 10 to 400. @defaultValue 100 */
  zoom?: number;
  /** Color of the sheet's tab, as hex: `"1F6FEB"`. */
  tabColor?: ColorStyle;
}

export interface SheetProtectionOptions {
  enabled?: boolean;
  password?: string;
  selectLockedCells?: boolean;
  selectUnlockedCells?: boolean;
  formatCells?: boolean;
  formatColumns?: boolean;
  formatRows?: boolean;
  insertColumns?: boolean;
  insertRows?: boolean;
  insertHyperlinks?: boolean;
  deleteColumns?: boolean;
  deleteRows?: boolean;
  sort?: boolean;
  autoFilter?: boolean;
  pivotTables?: boolean;
  objects?: boolean;
  scenarios?: boolean;
}

export type SheetProtectionInput = boolean | SheetProtectionOptions;

export interface ResolvedSheetProtectionOptions {
  sheet: boolean;
  password?: string;
  objects?: boolean;
  scenarios?: boolean;
  formatCells?: boolean;
  formatColumns?: boolean;
  formatRows?: boolean;
  insertColumns?: boolean;
  insertRows?: boolean;
  insertHyperlinks?: boolean;
  deleteColumns?: boolean;
  deleteRows?: boolean;
  selectLockedCells?: boolean;
  sort?: boolean;
  autoFilter?: boolean;
  pivotTables?: boolean;
  selectUnlockedCells?: boolean;
}

export function resolveSheetProtection(
  protection?: SheetProtectionInput,
): ResolvedSheetProtectionOptions | undefined {
  if (!protection) {
    return undefined;
  }

  const options = protection === true ? {} : protection;
  if (protection !== true && options.enabled === false) {
    return undefined;
  }

  return {
    sheet: true,
    password: options.password,
    objects: options.objects === false ? true : undefined,
    scenarios: options.scenarios === false ? true : undefined,
    formatCells: options.formatCells === true ? false : undefined,
    formatColumns: options.formatColumns === true ? false : undefined,
    formatRows: options.formatRows === true ? false : undefined,
    insertColumns: options.insertColumns === true ? false : undefined,
    insertRows: options.insertRows === true ? false : undefined,
    insertHyperlinks: options.insertHyperlinks === true ? false : undefined,
    deleteColumns: options.deleteColumns === true ? false : undefined,
    deleteRows: options.deleteRows === true ? false : undefined,
    selectLockedCells: options.selectLockedCells === false ? true : undefined,
    sort: options.sort === true ? false : undefined,
    autoFilter: options.autoFilter === true ? false : undefined,
    pivotTables: options.pivotTables === true ? false : undefined,
    selectUnlockedCells: options.selectUnlockedCells === false ? true : undefined,
  };
}

export interface WorkbookProtectionOptions {
  enabled?: boolean;
  password?: string;
  structure?: boolean;
  windows?: boolean;
}

export type WorkbookProtectionInput = boolean | WorkbookProtectionOptions;

export interface ResolvedWorkbookProtectionOptions {
  lockStructure?: boolean;
  lockWindows?: boolean;
  workbookPassword?: string;
}

export function resolveWorkbookProtection(
  protection?: WorkbookProtectionInput,
): ResolvedWorkbookProtectionOptions | undefined {
  if (!protection) {
    return undefined;
  }

  const options = protection === true ? {} : protection;
  if (protection !== true && options.enabled === false) {
    return undefined;
  }

  const lockStructure = options.structure ?? true;
  const lockWindows = options.windows ?? false;

  if (!lockStructure && !lockWindows && !options.password) {
    return undefined;
  }

  return {
    lockStructure: lockStructure ? true : undefined,
    lockWindows: lockWindows ? true : undefined,
    workbookPassword: options.password,
  };
}

export interface PlannedSummaryCell {
  columnId: string;
  summaryIndex: number;
  value: SummaryResolvedValue;
  style?: CellStyle;
  conditionalFormatting?: WorksheetConditionalFormattingBlock[];
  unstyled?: boolean;
}

export interface BufferedTablePlan<T extends object> {
  id: string;
  title?: string | RichText;
  context?: SchemaContext;
  render?: ReportTableRenderOptions;
  rowCount: number;
  /** The records, as given and in the order they are written, for a block's `reduce`. */
  records: readonly T[];
  compiledBody?: {
    compiled: import("../planner/compiled").CompiledTable<T>;
    rowCount: number;
    preparedColumns: Array<unknown[] | undefined>;
  };
  planner: PlannerResult<T>;
  defaults?: TableStyleDefaults;
  /** How the table pads its body cells. */
  cellPadding?: TableCellPaddingPlan;
  theme?: SpreadsheetTheme;
  summaries: PlannedSummaryCell[];
  /** Summary formulas store their computed value (`formulaValues: "all"`). */
  storeFormulaValues?: boolean;
  conditionalFormatting?: WorksheetConditionalFormattingBlock[];
  dataValidations?: WorksheetDataValidation[];
  hyperlinks?: WorksheetHyperlink[];
  images?: WorksheetImage[];
  autoFilter: boolean;
  excelTable?: ResolvedExcelTableOptions;
  subRowGroups?: SubRowGroups;
  /** The `groupBy` levels of a grouped table. */
  rowGroups?: import("../row-groups/plan").ResolvedRowGroupLevel[];
  notes?: TableNote[];
  /** The tables this table's formulas read, when its schema declares any with `.uses()`. */
  crossTables?: import("./internal/cross-table").FormulaTableResolver;
}

export interface BufferedExcelTablePart {
  sheetIndex: number;
  tableId: string;
  xml: string;
  relId: string;
}

export interface BufferedSheetPlan {
  name: string;
  layout?: SheetLayoutOptions;
  view?: SheetViewOptions;
  protection?: ResolvedSheetProtectionOptions;
  state?: SheetVisibility;
  print?: SheetPrintOptions;
  tables: BufferedTablePlan<any>[];
  /** Blocks of the sheet, in declaration order. */
  blocks?: BlockPlan[];
  charts?: ChartPlan[];
  pivots?: PivotPlan[];
}

export interface BufferedWorkbookPlan {
  sheets: BufferedSheetPlan[];
  excelTables: BufferedExcelTablePart[];
  protection?: ResolvedWorkbookProtectionOptions;
  textOverflow?: import("./internal/limits").TextOverflowPolicy;
  properties?: import("../ooxml/doc-props").WorkbookProperties;
  /** Optional features the workbook was created with; see `BufferedFeatures`. */
  features?: import("./internal/features").BufferedFeatures;
  /** Report tables other tables read, by placeholder key, when any formula reads one. */
  crossTables?: { nonce: string; tables: ReadonlyMap<number, BufferedTablePlan<any>> };
}

export interface StreamWorkbookSink {
  write(chunk: Uint8Array): Promise<void>;
  close(): Promise<void>;
  /** Ends the output with an error instead of finishing it. Called when the export fails. */
  abort?(error: Error): Promise<void> | void;
}

export interface StreamSheetSpool {
  append(chunk: Uint8Array): Promise<void>;
  read(): AsyncIterable<Uint8Array>;
  close(): Promise<void>;
}

export interface StreamSpoolFactory {
  create(sheetName: string): Promise<StreamSheetSpool>;
  /** Releases every spool created by this factory. Must be safe to call more than once. */
  dispose?(): Promise<void>;
}

export interface StreamTableCommit<T extends object> {
  rows: readonly T[];
}

export interface StreamTableInput<
  T extends object,
  TSelectableId extends string = string,
  TSchema extends SchemaDefinition<T, string, string, string, any, any, any, any> =
    SchemaDefinition<T, string, string, string, any, any, any, any>,
> {
  schema: TSchema;
  select?: TableSelection<TSelectableId>;
}

export interface StreamReportTableInput<
  T extends object,
  TSelectableId extends string = string,
  TSchemaContext extends SchemaContext = SchemaContext,
> extends StreamTableInput<T, TSelectableId> {
  title?: LazyRichText<SchemaTextContext<TSchemaContext>>;
  schema: ReportSchemaDefinition<T, string, string, string, TSchemaContext, any, any>;
  context?: TSchemaContext;
  theme?: SpreadsheetTheme;
  autoFilter?: boolean;
  defaults?: TableStyleDefaults;
  render?: ReportTableRenderOptions;
  /**
   * Groups each record's sub-rows (from an accessor that returns an array) under its first row, so
   * readers can fold them with Excel's outline buttons. `{ collapsed: true }` writes them folded.
   */
  groupSubRows?: boolean | { collapsed?: boolean };
  /**
   * Groups the records by the value of a column, one entry per level (at most 7). Rows must arrive
   * sorted by every level: a key that comes back after its group closed throws.
   */
  groupBy?: readonly AnyRowGroupLevel[];
}

export interface StreamExcelTableInput<
  T extends object,
  TSelectableId extends string = string,
  TSchemaContext extends SchemaContext = SchemaContext,
> extends StreamTableInput<
  T,
  TSelectableId,
  ExcelTableSchemaDefinition<T, string, string, string, TSchemaContext, any, any>
> {
  schema: ExcelTableSchemaDefinition<T, string, string, string, TSchemaContext, any, any>;
  context?: TSchemaContext;
  theme?: SpreadsheetTheme;
  name?: string;
  style?: ExcelTableStyle;
  autoFilter?: boolean;
  totalsRow?: boolean;
  defaults?: TableStyleDefaults;
}

export type AnyStreamTableInput<
  T extends object,
  TSelectableId extends string = string,
  TSchemaContext extends SchemaContext = SchemaContext,
> =
  | StreamReportTableInput<T, TSelectableId, TSchemaContext>
  | StreamExcelTableInput<T, TSelectableId, TSchemaContext>;
