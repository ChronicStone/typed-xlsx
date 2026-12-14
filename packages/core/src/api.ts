import { resolveSyncDeflate } from "./archive/zip";
import type { WorkbookFormulaValues } from "./workbook/internal/formula-values";
import type { JoinUnion, ValidateKeys } from "./core/type-errors";
import type {
  ExcelTableSchemaDefinition,
  ReportSchemaDefinition,
  SchemaContext,
  SchemaDefinition,
  SchemaContextOf,
  SchemaDynamicId,
  SchemaGroupId,
  SchemaKind,
  SchemaColumnValues,
  SchemaTablesOf,
  SparklineColumnValue,
} from "./schema/builder";
import { ExcelTableSchemaBuilder, SchemaBuilder } from "./schema/builder";
import { BufferedWorkbookBuilder } from "./workbook/buffered";
import { StreamWorkbookBuilder } from "./workbook/stream";
import type {
  BufferedExcelTableInput,
  BufferedReportTableInput,
  ReportTableRenderOptions,
  SheetLayoutOptions,
  SheetProtectionInput,
  SheetViewOptions,
  StreamExcelTableInput,
  StreamReportTableInput,
  StreamSheetSpool,
  StreamSpoolFactory,
  StreamWorkbookSink,
  TableStyleDefaults,
  TableSelection,
  WorkbookProtectionInput,
} from "./workbook/types";
import { MemorySpoolFactory } from "./workbook/internal/memory";
import type { SheetPrintOptions, SheetVisibility } from "./print/types";
import type { TextOverflowPolicy } from "./workbook/internal/limits";
import { writeFileChunk } from "./workbook/internal/file-write";
import {
  NodeWritableWorkbookSink,
  WebWritableWorkbookSink,
  WorkbookByteStream,
} from "./workbook/internal/stream-sinks";
import type { NodeBufferLike, NodeReadableLike, NodeWritableLike } from "./node-types";
import type { BufferedFeatures } from "./workbook/internal/features";
import { fullBufferedFeatures } from "./workbook/internal/full-features";
import type { TimeZone } from "./time-zone";
import type { WorkbookProperties } from "./ooxml/doc-props";
import type { SpreadsheetTheme } from "./styles/theme";
import type {
  ChartBookAddSheet,
  ChartBookAddTable,
  ChartMark,
  ChartPivotIdGuard,
  ChartRefs,
  ChartSheetNameGuard,
  ChartSpec,
  ChartSpecGuard,
  ChartTable,
  ChartTableIdGuard,
  ChartTableShapeOf,
  EmptyChartBook,
  GroupedChartTableShape,
  SchemaRecordOf,
  TableRefs,
  TableSource,
} from "./chart/types";
import { withTableSource } from "./workbook/internal/table-source";
import type { StreamTableGroupBy, TableGroupBy } from "./row-groups/types";
import { createChartTable } from "./chart/table";
import type {
  BlockBuild,
  BlockIdGuard,
  BlockShape,
  BlockSpec,
  BlockTable,
  CheckedBlockSpec,
} from "./block/types";
import { blockTableName, createBlockTable } from "./block/refs";
import type { PivotChartSource, PivotShape, PivotSpec } from "./pivot/types";
import { STREAM_PIVOT_SOURCE } from "./pivot/stream-source";
import {
  commitPages,
  type CommitPagesOptions,
  type CommitPagesResult as WorkbookCommitPagesResult,
} from "./workbook/internal/commit-pages";

/** How the writer treats text longer than Excel's per-cell limit. See `textOverflow`. */
export type WorkbookTextOverflow = TextOverflowPolicy;
export type { WorkbookFormulaValues };

export interface WorkbookOptions {
  protection?: WorkbookProtectionInput;
  /**
   * What to do with text longer than Excel's 32,767-character cell limit: a cell value, a header, a
   * title, a group header, a summary cell or a totals label.
   *
   * - `"error"` (default) throws, naming the cell.
   * - `"truncate"` cuts the text to 32,767 characters, ending with `…`, and writes the file. Text
   *   within the limit is written as is. The headers of a native Excel table are never cut, as they
   *   name its columns: one over the limit still throws.
   *
   * @defaultValue "error"
   */
  textOverflow?: WorkbookTextOverflow;
  /**
   * Which formula cells also store the value computed at export time, for readers that do not
   * recalculate: file previews (Quick Look, mail and drive previews) and value readers (pandas,
   * openpyxl with `data_only=True`). Excel recalculates every formula on open either way.
   *
   * - `"all"` (default): report and Excel table formula columns, totals rows, and summary
   *   formulas over a column (`s.formula("sum")`, `column.cells().sum()`).
   * - `"excel-table"`: only Excel table formula columns and totals rows, as before 5.4.
   *
   * A formula whose result is not certain (`fx.call`, `TEXT`, `TODAY`, text Excel may read as a
   * date…) never stores a value, whatever this option says.
   *
   * @defaultValue "all"
   */
  formulaValues?: WorkbookFormulaValues;
  /**
   * How `Date` values are written. Excel stores dates without a zone, so a `Date` (an instant) has
   * to be read in one:
   *
   * - `"utc"` (default) writes its UTC date and time. Right for dates built with `Date.UTC()` or
   *   parsed from `"2026-03-14"`.
   * - `"local"` writes the runtime's local time. Right for `new Date(2026, 2, 14)` and for database
   *   drivers that return DATE columns as local midnight, such as `pg` and `mysql2`.
   * - An IANA name such as `"Europe/Paris"` writes the wall clock in that zone, whatever the
   *   server's zone.
   *
   * A column's own `timeZone` overrides it. `transform`, `style` and `format` callbacks still get the
   * original `Date`.
   *
   * @defaultValue "utc"
   */
  timeZone?: TimeZone;
  /**
   * File properties shown in Excel's File > Info: title, subject, author, keywords, description,
   * category, company, created and modified dates. Nothing is written when omitted.
   */
  properties?: WorkbookProperties;
}
type AnySchemaDefinition = SchemaDefinition<any, any, any, any, any, any, any, any>;
type AnyReportSchemaDefinition = ReportSchemaDefinition<any, any, any, any, any, any, any>;
type AnyExcelTableSchemaDefinition = ExcelTableSchemaDefinition<any, any, any, any, any, any, any>;
type SchemaRow<TSchema extends AnySchemaDefinition> =
  TSchema extends SchemaDefinition<infer TRow, any, any, any, any, any, any, any> ? TRow : never;
type SchemaColumnIds<TSchema extends AnySchemaDefinition> =
  TSchema extends SchemaDefinition<any, infer TColumnId, any, any, any, any, any, any>
    ? TColumnId
    : never;
type SchemaGroupIds<TSchema extends AnySchemaDefinition> = SchemaGroupId<TSchema>;
type SchemaDynamicIds<TSchema extends AnySchemaDefinition> = SchemaDynamicId<TSchema>;
// A conditional rather than a plain union, so editors print the ids instead of this alias name.
type SchemaSelectableIds<TSchema extends AnySchemaDefinition> = TSchema extends unknown
  ? SchemaColumnIds<TSchema> | SchemaGroupIds<TSchema> | SchemaDynamicIds<TSchema>
  : never;
type SchemaResolvedContext<TSchema extends AnySchemaDefinition> = SchemaContextOf<TSchema>;
/**
 * The schema's context read from its `__context` field rather than inferred, so it still resolves
 * when the context is a type parameter (a helper generic over the context type). Only used for the
 * `context` field: while a call is being inferred, TypeScript keeps `undefined` in this lookup, so
 * callbacks such as `title` read the inferred version above.
 */
type SchemaFieldContext<TSchema extends AnySchemaDefinition> = Required<
  Pick<TSchema, "__context">
>["__context"];
type IsExactlyUnknown<T> = unknown extends T ? ([T] extends [unknown] ? true : false) : false;
/**
 * `context` is required when the schema declares one. The second member accepts
 * `{ context: TContext }` when the context type is still a type parameter, which the first can't
 * decide; for a schema with a context it requires `context` too. A schema without context accepts
 * one and ignores it.
 */
type WorkbookTableContextField<TSchema extends AnySchemaDefinition> =
  | (IsExactlyUnknown<SchemaResolvedContext<TSchema>> extends true
      ? { context?: never }
      : { context: SchemaResolvedContext<TSchema> })
  | { context: SchemaFieldContext<TSchema> };

type Present<T> = Exclude<T, null | undefined>;
type BoundColumns<TSource> =
  TSource extends TableSource<infer TColumns> ? Present<TColumns> : never;

/** What is wrong with the table bound to `TName`, against the columns the schema reads. */
type BoundTableProblems<TName extends string, TNeeded, TGiven> = unknown extends TGiven
  ? never
  : // A table that is not in the chain is already reported where it is named.
    [keyof TGiven] extends [never]
    ? never
    : {
        [K in keyof TNeeded & string]: K extends keyof TGiven
          ? unknown extends TNeeded[K]
            ? never
            : [Present<TGiven[K]>] extends [Present<TNeeded[K]>]
              ? never
              : `the table bound to '${TName}' holds another type in column '${K}' than the schema '${TName}' was declared with`
          : `the table bound to '${TName}' has no column '${K}'. Its columns: ${JoinUnion<keyof TGiven & string>}`;
      }[keyof TNeeded & string];

type TableBindingProblems<TUses, TBound> =
  | {
      [
        K in Exclude<keyof TBound, keyof TUses> & string
      ]: `tables binds '${K}', which the schema does not read. It reads: ${JoinUnion<keyof TUses & string>}`;
    }[Exclude<keyof TBound, keyof TUses> & string]
  | {
      [K in keyof TUses & keyof TBound & string]: BoundTableProblems<
        K,
        TUses[K],
        BoundColumns<TBound[K]>
      >;
    }[keyof TUses & keyof TBound & string];

/** Readable `✗ …` requirements when a bound table does not have what the schema reads. */
type TableBindingGuard<TUses, TBound> = [TableBindingProblems<TUses, TBound>] extends [never]
  ? unknown
  : { readonly [P in TableBindingProblems<TUses, TBound> as `✗ ${P}`]: true };

/**
 * `tables` is required when the schema reads other tables (`.uses()`), with one table per name,
 * from tables declared earlier in the chain. A schema that reads none takes no `tables`.
 */
type WorkbookTableTablesField<
  TSchema extends AnySchemaDefinition,
  TBook,
  TSheet extends string,
  TBound,
> = [keyof SchemaTablesOf<TSchema>] extends [never]
  ? unknown
  : IsAnyTables<SchemaTablesOf<TSchema>> extends true
    ? {
        /** Typed `any` (a helper over any schema): bound when the schema reads tables. */
        tables?: (args: { refs: TableRefs<TBook, TSheet> }) => Record<string, TableSource>;
      }
    : {
        /**
         * The table of the workbook behind each name the schema reads with `.uses()`, from tables
         * declared earlier in the chain: `({ refs }) => ({ rates: refs.sheet("Rates").table("fx") })`.
         */
        tables: (args: {
          refs: TableRefs<TBook, TSheet>;
        }) => TBound & { [K in keyof SchemaTablesOf<TSchema>]: TableSource };
      } & TableBindingGuard<SchemaTablesOf<TSchema>, TBound>;

/** Whether a schema's tables are typed `any`, as in a helper that takes any schema. */
type IsAnyTables<TTables> = 0 extends 1 & TTables ? true : false;

/** `tables` of a streamed table: the streamed tables themselves, by name. */
type WorkbookStreamTablesField<TSchema extends AnySchemaDefinition, TBound> = [
  keyof SchemaTablesOf<TSchema>,
] extends [never]
  ? unknown
  : IsAnyTables<SchemaTablesOf<TSchema>> extends true
    ? { tables?: Record<string, TableSource> }
    : {
        /** The streamed table behind each name the schema reads with `.uses()`. */
        tables: TBound & { [K in keyof SchemaTablesOf<TSchema>]: TableSource };
      } & TableBindingGuard<SchemaTablesOf<TSchema>, TBound>;

/**
 * Where a sheet's tab sits, next to a sheet declared earlier in the chain: right before or right
 * after it.
 */
export type SheetPlace<TSheetName = string> =
  | { before: TSheetName; after?: never }
  | { after: TSheetName; before?: never };

/** `place` of a sheet takes a sheet declared earlier in the chain. */
type SheetPlaceOption<TBook> = {
  /**
   * Shows this sheet's tab right before or right after an earlier sheet, such as a summary that
   * reads the data of sheets declared before it: `.sheet("Summary", { place: { before: "Data" } })`.
   */
  place?: SheetPlace<keyof TBook & string>;
};

/**
 * Reports unknown chart options. A spec returned from a callback skips TypeScript's own check for
 * unknown keys, so a typo such as `titel` would otherwise pass silently.
 */
type ChartSpecKeys<TSpec> = ValidateKeys<TSpec, keyof ChartSpec, "a chart option">;

/**
 * Reports unknown table options with the options of that schema kind, instead of TypeScript's
 * "does not exist in type WorkbookReportTableInput<SchemaDefinition<…>>".
 */
type TableOptionKeys<
  TInput,
  TSchema extends AnySchemaDefinition,
  TReportKeys,
  TExcelKeys,
> = ValidateKeys<
  TInput,
  // Picked from the schema's kind, which resolves even when the schema's row or context is a
  // type parameter, so helpers generic over them still get the check instead of an error.
  | ((TSchema["kind"] extends "excel-table" ? TExcelKeys : TReportKeys) & PropertyKey)
  // Offered only to schemas that read other tables, so other schemas' messages stay the same.
  | ([keyof SchemaTablesOf<TSchema>] extends [never] ? never : "tables"),
  "a table option"
>;
type BufferedTableKeys = keyof WorkbookReportTableInput<AnyReportSchemaDefinition, any> | "context";
type BufferedExcelTableKeys =
  | keyof WorkbookExcelTableInput<AnyExcelTableSchemaDefinition, any>
  | "context";
type StreamTableKeys = keyof WorkbookStreamTableOptions<AnyReportSchemaDefinition, any> | "context";
type StreamExcelTableKeys =
  | keyof WorkbookStreamExcelTableOptions<AnyExcelTableSchemaDefinition, any>
  | "context";

export interface WorkbookSheetOptions extends SheetLayoutOptions, SheetViewOptions {
  protection?: SheetProtectionInput;
  /**
   * `"hidden"` hides the sheet's tab; readers can unhide it from Excel. `"veryHidden"` hides it so
   * it can only be shown again from VBA. At least one sheet of the workbook must stay visible.
   *
   * @defaultValue "visible"
   */
  visibility?: SheetVisibility;
  /** Page setup used when the sheet is printed or saved as PDF. */
  print?: SheetPrintOptions;
}

export type WorkbookTableDefaults = TableStyleDefaults;
export type WorkbookReportRenderOptions = ReportTableRenderOptions;
export type WorkbookTheme = SpreadsheetTheme;

export interface WorkbookReportTableInput<
  TSchema extends AnyReportSchemaDefinition,
  TSelection extends TableSelection<SchemaSelectableIds<TSchema>> | undefined = undefined,
> extends Omit<
  BufferedReportTableInput<
    SchemaRow<TSchema>,
    SchemaSelectableIds<TSchema>,
    SchemaResolvedContext<TSchema>
  >,
  "schema" | "select" | "context" | "groupBy"
> {
  schema: TSchema;
  select?: TSelection;
  /**
   * Groups the records by the value of a column, one entry per level (at most 7). Each group gets a
   * label row and, with `subtotals`, subtotal rows, and folds with Excel's outline buttons.
   */
  groupBy?: TableGroupBy<
    ChartTableShapeOf<TSchema, TSelection>["columns"],
    SchemaResolvedContext<TSchema>
  >;
}
export interface WorkbookExcelTableInput<
  TSchema extends AnyExcelTableSchemaDefinition,
  TSelection extends TableSelection<SchemaSelectableIds<TSchema>> | undefined = undefined,
> extends Omit<
  BufferedExcelTableInput<
    SchemaRow<TSchema>,
    SchemaSelectableIds<TSchema>,
    SchemaResolvedContext<TSchema>
  >,
  "schema" | "select" | "context"
> {
  schema: TSchema;
  select?: TSelection;
}
export type WorkbookReportTableOptions<
  TSchema extends AnyReportSchemaDefinition,
  TSelection extends TableSelection<SchemaSelectableIds<TSchema>> | undefined = undefined,
> = WorkbookReportTableInput<TSchema, TSelection> & WorkbookTableContextField<TSchema>;
export type WorkbookExcelTableOptions<
  TSchema extends AnyExcelTableSchemaDefinition,
  TSelection extends TableSelection<SchemaSelectableIds<TSchema>> | undefined = undefined,
> = WorkbookExcelTableInput<TSchema, TSelection> & WorkbookTableContextField<TSchema>;
export type WorkbookTableInput<
  TSchema extends AnySchemaDefinition,
  TSelection extends TableSelection<SchemaSelectableIds<TSchema>> | undefined = undefined,
> = TSchema extends AnyExcelTableSchemaDefinition
  ? WorkbookExcelTableInput<TSchema, TSelection>
  : TSchema extends AnyReportSchemaDefinition
    ? WorkbookReportTableInput<TSchema, TSelection>
    : never;
export type WorkbookTableOptions<
  TSchema extends AnySchemaDefinition,
  TSelection extends TableSelection<SchemaSelectableIds<TSchema>> | undefined = undefined,
> = TSchema extends AnyExcelTableSchemaDefinition
  ? WorkbookExcelTableOptions<TSchema, TSelection>
  : TSchema extends AnyReportSchemaDefinition
    ? WorkbookReportTableOptions<TSchema, TSelection>
    : never;

export interface Workbook {
  sheet<const TName extends string>(
    name: TName,
    options?: WorkbookSheetOptions,
  ): WorkbookSheet<ChartBookAddSheet<EmptyChartBook, TName>, TName>;
  /**
   * Builds the file and resolves with its bytes, compressed with `node:zlib` when the runtime has
   * it (Node, Bun, Deno) and otherwise with the Web `CompressionStream` (browsers, Workers).
   */
  toUint8Array(): Promise<Uint8Array>;
  /**
   * Builds the file synchronously. Needs `node:zlib` (Node, Bun, Deno) and throws without it; in
   * browsers and Workers use `await toUint8Array()`.
   */
  toUint8ArraySync(): Uint8Array;
  /**
   * The file as a Node `Buffer`, built synchronously like {@link toUint8ArraySync}. Throws where
   * `Buffer` or `node:zlib` does not exist (browsers, Workers).
   */
  toBuffer(): NodeBufferLike;
  /**
   * Builds the file and resolves with a `Blob` of type
   * `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`. Compresses with
   * `node:zlib` when present, otherwise with the Web `CompressionStream`, so the file is as small
   * in browsers and Workers as in Node.
   *
   * @example
   * const url = URL.createObjectURL(await workbook.toBlob());
   */
  toBlob(): Promise<Blob>;
  /**
   * Writes the file at `filePath`, creating missing parent folders. Writes to a temporary file next
   * to it and renames it when complete, so a failure leaves the previous file untouched.
   */
  writeToFile(filePath: string): Promise<void>;
}

/**
 * The workbook `createWorkbook()` from `typed-xlsx/core` returns: the same as {@link Workbook}
 * without charts, pivot tables and sparkline columns, whose code a bundle then leaves out.
 */
export interface CoreWorkbook {
  sheet<const TName extends string>(
    name: TName,
    options?: WorkbookSheetOptions,
  ): CoreWorkbookSheet<ChartBookAddSheet<EmptyChartBook, TName>, TName>;
  toUint8Array(): Promise<Uint8Array>;
  toUint8ArraySync(): Uint8Array;
  /** The file as a Node `Buffer`. Throws where `Buffer` or `node:zlib` does not exist. */
  toBuffer(): NodeBufferLike;
  toBlob(): Promise<Blob>;
  writeToFile(filePath: string): Promise<void>;
}

/**
 * A sheet of a {@link CoreWorkbook}: {@link WorkbookSheet} without `chart()` and `pivot()`. It keeps
 * the same registry of declared tables, which blocks read through `refs` and the `tables` option
 * binds.
 */
/** Sparkline columns of a schema: `typed-xlsx/core` has no sparklines, so it refuses them. */
type SparklineColumnIds<TSchema> = {
  [K in keyof SchemaColumnValues<TSchema>]: [SchemaColumnValues<TSchema>[K]] extends [never]
    ? never
    : SchemaColumnValues<TSchema>[K] extends SparklineColumnValue
      ? K
      : never;
}[keyof SchemaColumnValues<TSchema>] &
  string;
type CoreSparklineGuard<TSchema> = [SparklineColumnIds<TSchema>] extends [never]
  ? unknown
  : {
      readonly [
        P in `✗ column '${SparklineColumnIds<TSchema>}' is a sparkline, which typed-xlsx/core does not include: import createWorkbook from "typed-xlsx"`
      ]: true;
    };

export interface CoreWorkbookSheet<TBook = EmptyChartBook, TSheet extends string = string> {
  table<
    TSchema extends AnySchemaDefinition,
    const TSelection extends TableSelection<SchemaSelectableIds<TSchema>> | undefined = undefined,
    const TTableId extends string = string,
    const TInput = unknown,
    const TBound = unknown,
  >(
    id: TTableId,
    input: CoreSparklineGuard<TSchema> &
      WorkbookTableTablesField<TSchema, TBook, TSheet, TBound> &
      WorkbookTableOptions<TSchema, TSelection> &
      ChartTableIdGuard<TTableId, TBook, TSheet> &
      TableOptionKeys<TInput, TSchema, BufferedTableKeys, BufferedExcelTableKeys> & {
        schema: TSchema;
      },
  ): CoreWorkbookSheet<
    ChartBookAddTable<TBook, TSheet, TTableId, ChartTableShapeOf<TSchema, TSelection>>,
    TSheet
  >;
  /** Adds report chrome around the tables. See {@link WorkbookSheet.block}. */
  block<
    const TBlockId extends string,
    const TSpec = unknown,
    const TFields = readonly [],
    const TKpis = readonly [],
  >(
    id: TBlockId & BlockIdGuard<TBlockId, TBook, TSheet>,
    build: BlockBuild<TBook, TSheet, TSpec, TFields, TKpis>,
  ): CoreWorkbookSheet<ChartBookAddTable<TBook, TSheet, TBlockId, BlockShape>, TSheet>;
  /** Starts the next sheet of the same workbook. */
  sheet<const TName extends string>(
    name: TName & ChartSheetNameGuard<TName, TBook>,
    options?: WorkbookSheetOptions & SheetPlaceOption<TBook>,
  ): CoreWorkbookSheet<ChartBookAddSheet<TBook, TName>, TName>;
  toUint8Array(): Promise<Uint8Array>;
  toUint8ArraySync(): Uint8Array;
  toBuffer(): NodeBufferLike;
  toBlob(): Promise<Blob>;
  writeToFile(filePath: string): Promise<void>;
}

/**
 * A sheet in a buffered workbook. Chaining `.table()`, `.chart()` and `.sheet()` keeps a
 * type-level registry of every table declared so far (`TBook`), which charts read through `refs`.
 */
export interface WorkbookSheet<TBook = EmptyChartBook, TSheet extends string = string> {
  /**
   * One signature for report and Excel table schemas: with an overload per schema kind, a mistake
   * was reported as "No overload matches this call" with both signatures dumped.
   */
  table<
    TSchema extends AnySchemaDefinition,
    const TSelection extends TableSelection<SchemaSelectableIds<TSchema>> | undefined = undefined,
    const TTableId extends string = string,
    const TInput = unknown,
    const TBound = unknown,
  >(
    id: TTableId,
    input: WorkbookTableTablesField<TSchema, TBook, TSheet, TBound> &
      WorkbookTableOptions<TSchema, TSelection> &
      ChartTableIdGuard<TTableId, TBook, TSheet> &
      TableOptionKeys<TInput, TSchema, BufferedTableKeys, BufferedExcelTableKeys> & {
        // Infers the schema directly, so a wrapper forwarding `WorkbookTableOptions<S>` compiles.
        schema: TSchema;
      },
  ): WorkbookSheet<
    ChartBookAddTable<TBook, TSheet, TTableId, TableChartShapeOf<TSchema, TSelection, TInput>>,
    TSheet
  >;
  /**
   * Adds a native Excel chart built from marks of tables declared earlier in the chain:
   * `refs.table(id)` on this sheet, `refs.sheet(name).table(id)` on another one.
   *
   * @example
   * .chart("revenue", ({ refs }) => ({
   *   title: "Revenue vs target",
   *   marks: [
   *     refs.table("sales").bar({ x: "month", y: "revenue" }),
   *     refs.table("targets").line({ x: "month", y: "target" }),
   *   ],
   * }))
   */
  chart<
    const TMarks extends readonly [ChartMark<any, any>, ...ChartMark<any, any>[]],
    const TSpec = unknown,
  >(
    id: string,
    build: (args: {
      refs: ChartRefs<TBook, TSheet>;
    }) => ChartSpec<TMarks> & ChartSpecGuard<TMarks> & ChartSpecKeys<TSpec>,
  ): WorkbookSheet<TBook, TSheet>;
  /**
   * Adds a native Excel pivot table over a table declared earlier in the chain. Excel refreshes it
   * when the file opens; the library also writes its totals, so the file reads right before that.
   *
   * @example
   * .pivot("byRegion", ({ refs }) =>
   *   refs.table("sales").pivot({ rows: ["region"], columns: ["month"], values: { revenue: "sum" } }),
   * )
   */
  pivot<const TPivotId extends string, TShape extends PivotShape>(
    id: TPivotId & ChartPivotIdGuard<TPivotId, TBook, TSheet>,
    build: (args: { refs: ChartRefs<TBook, TSheet> }) => PivotSpec<TShape>,
  ): WorkbookSheet<ChartBookAddTable<TBook, TSheet, TPivotId, TShape>, TSheet>;
  /**
   * Adds report chrome around the tables: a logo, a title, a subtitle, label and value lines, and
   * KPIs. A KPI can be a live formula over a table declared earlier in the chain. `place` puts the
   * block next to a table or block of this sheet.
   *
   * @example
   * .block("head", ({ refs }) => ({
   *   place: { above: "invoices" },
   *   title: "Q1 invoices",
   *   fields: [{ label: "Period", value: "Jan to Mar 2026" }],
   *   kpis: [{ label: "Total", value: refs.table("invoices").column("total").sum() }],
   * }))
   */
  block<
    const TBlockId extends string,
    const TSpec = unknown,
    const TFields = readonly [],
    const TKpis = readonly [],
  >(
    id: TBlockId & BlockIdGuard<TBlockId, TBook, TSheet>,
    build: BlockBuild<TBook, TSheet, TSpec, TFields, TKpis>,
  ): WorkbookSheet<ChartBookAddTable<TBook, TSheet, TBlockId, BlockShape>, TSheet>;
  /** Starts the next sheet of the same workbook, keeping the tables declared so far. */
  sheet<const TName extends string>(
    name: TName & ChartSheetNameGuard<TName, TBook>,
    options?: WorkbookSheetOptions & SheetPlaceOption<TBook>,
  ): WorkbookSheet<ChartBookAddSheet<TBook, TName>, TName>;
  /**
   * Builds the file and resolves with its bytes, compressed with `node:zlib` when the runtime has
   * it (Node, Bun, Deno) and otherwise with the Web `CompressionStream` (browsers, Workers).
   */
  toUint8Array(): Promise<Uint8Array>;
  /**
   * Builds the file synchronously. Needs `node:zlib` (Node, Bun, Deno) and throws without it; in
   * browsers and Workers use `await toUint8Array()`.
   */
  toUint8ArraySync(): Uint8Array;
  /**
   * The file as a Node `Buffer`, built synchronously like {@link toUint8ArraySync}. Throws where
   * `Buffer` or `node:zlib` does not exist (browsers, Workers).
   */
  toBuffer(): NodeBufferLike;
  /**
   * Builds the file and resolves with a `Blob` of type
   * `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`. Compresses with
   * `node:zlib` when present, otherwise with the Web `CompressionStream`, so the file is as small
   * in browsers and Workers as in Node.
   *
   * @example
   * const url = URL.createObjectURL(await workbook.toBlob());
   */
  toBlob(): Promise<Blob>;
  /**
   * Writes the file at `filePath`, creating missing parent folders. Writes to a temporary file next
   * to it and renames it when complete, so a failure leaves the previous file untouched.
   */
  writeToFile(filePath: string): Promise<void>;
}

export interface WorkbookStreamOptions {
  protection?: WorkbookProtectionInput;
  /**
   * Where committed rows wait until the file is written:
   *
   * - `"file"`: a temporary folder (`tempDirectory`, or the OS temp directory). Memory stays flat.
   * - `"memory"`: in memory, for runtimes without a filesystem.
   *
   * @defaultValue `"file"` where `node:fs` exists (Node, Bun, Deno), `"memory"` elsewhere (browsers, Workers)
   */
  tempStorage?: "file" | "memory";
  tempDirectory?: string;
  /**
   * How cell text is stored.
   *
   * - `"auto"` (default) shares repeated text through `sharedStrings.xml` until the table holds
   *   65,536 distinct strings or 4,194,304 characters; after that, new text is written inline in
   *   the cell while text already in the table stays shared. Memory stays bounded.
   * - `"shared"` shares every distinct string. Smallest file when values repeat, but memory grows
   *   with the number of distinct strings.
   * - `"inline"` writes all text in the cells. No table is kept in memory.
   *
   * @defaultValue "auto"
   */
  strings?: WorkbookStreamStringMode;
  /**
   * What to do with text longer than Excel's 32,767-character cell limit: a cell value, a header, a
   * title, a group header, a summary cell or a totals label.
   *
   * - `"error"` (default) throws, naming the cell.
   * - `"truncate"` cuts the text to 32,767 characters, ending with `…`, and writes the file. Text
   *   within the limit is written as is. The headers of a native Excel table are never cut, as they
   *   name its columns: one over the limit still throws.
   *
   * @defaultValue "error"
   */
  textOverflow?: WorkbookTextOverflow;
  /**
   * Which formula cells also store the value computed at export time, for readers that do not
   * recalculate: file previews (Quick Look, mail and drive previews) and value readers (pandas,
   * openpyxl with `data_only=True`). Excel recalculates every formula on open either way.
   *
   * - `"all"` (default): report and Excel table formula columns, totals rows, and summary
   *   formulas over a column (`s.formula("sum")`, `column.cells().sum()`).
   * - `"excel-table"`: only Excel table formula columns and totals rows, as before 5.4.
   *
   * A formula whose result is not certain (`fx.call`, `TEXT`, `TODAY`, text Excel may read as a
   * date…) never stores a value, whatever this option says.
   *
   * @defaultValue "all"
   */
  formulaValues?: WorkbookFormulaValues;
  /**
   * How `Date` values are written. Excel stores dates without a zone, so a `Date` (an instant) has
   * to be read in one:
   *
   * - `"utc"` (default) writes its UTC date and time. Right for dates built with `Date.UTC()` or
   *   parsed from `"2026-03-14"`.
   * - `"local"` writes the runtime's local time. Right for `new Date(2026, 2, 14)` and for database
   *   drivers that return DATE columns as local midnight, such as `pg` and `mysql2`.
   * - An IANA name such as `"Europe/Paris"` writes the wall clock in that zone, whatever the
   *   server's zone.
   *
   * A column's own `timeZone` overrides it. `transform`, `style` and `format` callbacks still get the
   * original `Date`.
   *
   * @defaultValue "utc"
   */
  timeZone?: TimeZone;
  /**
   * File properties shown in Excel's File > Info: title, subject, author, keywords, description,
   * category, company, created and modified dates. Nothing is written when omitted.
   */
  properties?: WorkbookProperties;
}

export type WorkbookStreamStringMode = "auto" | "inline" | "shared";

export interface WorkbookStreamSheetOptions extends SheetLayoutOptions, SheetViewOptions {
  /**
   * Shows this sheet's tab right before or right after another sheet, such as a summary that
   * reads tables streamed before it: `.sheet("Summary", { place: { before: dataSheet } })`. Give the
   * sheet's handle, as returned by `workbook.sheet()`, or its name.
   */
  place?: SheetPlace<string | WorkbookSheetStream>;
  protection?: SheetProtectionInput;
  /**
   * `"hidden"` hides the sheet's tab; readers can unhide it from Excel. `"veryHidden"` hides it so
   * it can only be shown again from VBA. At least one sheet of the workbook must stay visible.
   *
   * @defaultValue "visible"
   */
  visibility?: SheetVisibility;
  /** Page setup used when the sheet is printed or saved as PDF. */
  print?: SheetPrintOptions;
}

export interface WorkbookStreamTableOptions<
  TSchema extends AnyReportSchemaDefinition,
  TSelection extends TableSelection<SchemaSelectableIds<TSchema>> | undefined = undefined,
> extends Omit<
  StreamReportTableInput<
    SchemaRow<TSchema>,
    SchemaSelectableIds<TSchema>,
    SchemaResolvedContext<TSchema>
  >,
  "schema" | "select" | "context" | "groupBy"
> {
  schema: TSchema;
  select?: TSelection;
  /**
   * Groups the records by the value of a column, one entry per level (at most 7). Rows must arrive
   * sorted by every level: a key that comes back after its group closed throws.
   */
  groupBy?: StreamTableGroupBy<
    ChartTableShapeOf<TSchema, TSelection>["columns"],
    SchemaResolvedContext<TSchema>
  >;
}
export interface WorkbookStreamExcelTableOptions<
  TSchema extends AnyExcelTableSchemaDefinition,
  TSelection extends TableSelection<SchemaSelectableIds<TSchema>> | undefined = undefined,
> extends Omit<
  StreamExcelTableInput<
    SchemaRow<TSchema>,
    SchemaSelectableIds<TSchema>,
    SchemaResolvedContext<TSchema>
  >,
  "schema" | "select" | "context"
> {
  schema: TSchema;
  select?: TSelection;
}
export type WorkbookStreamResolvedReportTableOptions<
  TSchema extends AnyReportSchemaDefinition,
  TSelection extends TableSelection<SchemaSelectableIds<TSchema>> | undefined = undefined,
> = WorkbookStreamTableOptions<TSchema, TSelection> & WorkbookTableContextField<TSchema>;
export type WorkbookStreamResolvedExcelTableOptions<
  TSchema extends AnyExcelTableSchemaDefinition,
  TSelection extends TableSelection<SchemaSelectableIds<TSchema>> | undefined = undefined,
> = WorkbookStreamExcelTableOptions<TSchema, TSelection> & WorkbookTableContextField<TSchema>;
export type WorkbookStreamResolvedTableOptions<
  TSchema extends AnySchemaDefinition,
  TSelection extends TableSelection<SchemaSelectableIds<TSchema>> | undefined = undefined,
> = TSchema extends AnyExcelTableSchemaDefinition
  ? WorkbookStreamResolvedExcelTableOptions<TSchema, TSelection>
  : TSchema extends AnyReportSchemaDefinition
    ? WorkbookStreamResolvedReportTableOptions<TSchema, TSelection>
    : never;

export interface WorkbookCommitBatch<TRow extends object> {
  rows: readonly TRow[];
}

export type { WorkbookCommitPagesResult };

export interface WorkbookCommitPagesOptions {
  /** Stops after the page being committed; pages committed before it stay written. */
  signal?: AbortSignal;
}

/**
 * A streamed table. Besides committing rows, it creates chart marks from its rendered columns,
 * such as `sales.line({ x: "month", y: "revenue" })`, for `sheet.chart(...)`.
 */
/**
 * A streamed table handle. Without the column parameters, `WorkbookTableStream<Row>` accepts the
 * handle of any table with that row type (its chart marks are then untyped), so code written for
 * the 4.x handle keeps compiling.
 */
export interface WorkbookTableStream<
  TRow extends object,
  // oxlint-disable-next-line typescript/no-explicit-any -- see above
  TColumns = any,
  // oxlint-disable-next-line typescript/no-explicit-any -- see above
  TDynamic extends string = any,
>
  extends ChartTable<TColumns, TDynamic>, BlockTable<TColumns, TRow> {
  /**
   * Writes one batch. All or nothing: when a row throws, none of the batch is written, so it can
   * be retried.
   */
  commit(batch: WorkbookCommitBatch<TRow>): Promise<void>;
  /**
   * Commits every page of a source (an array, a generator, a paginated API or a `ReadableStream`),
   * one at a time: the next page is only pulled once the previous commit resolves. Closes the
   * source's iterator on abort or error. Resolves with the number of commits and rows.
   *
   * @example
   * await table.commitPages(fetchOrderPages(), { signal: request.signal });
   */
  commitPages(
    pages:
      | Iterable<readonly TRow[]>
      | AsyncIterable<readonly TRow[]>
      | ReadableStream<readonly TRow[]>,
    options?: WorkbookCommitPagesOptions,
  ): Promise<WorkbookCommitPagesResult>;
  /**
   * Commits a source that yields one row at a time (a database cursor), in pages of `batchSize`.
   *
   * @example
   * await table.commitPages(db.orders.cursor(), { batchSize: 5_000 });
   */
  commitPages(
    rows: Iterable<TRow> | AsyncIterable<TRow> | ReadableStream<TRow>,
    options: WorkbookCommitPagesOptions & { batchSize: number },
  ): Promise<WorkbookCommitPagesResult>;
}

type StreamTableOf<
  TSchema extends AnySchemaDefinition,
  TSelection,
  TInput = unknown,
> = TInput extends { groupBy: unknown }
  ? WorkbookGroupedTableStream<
      SchemaRow<TSchema>,
      ChartTableShapeOf<TSchema, TSelection>["columns"]
    >
  : ChartTableShapeOf<TSchema, TSelection> extends {
        columns: infer TColumns;
        dynamic: infer TDynamic extends string;
      }
    ? WorkbookTableStream<SchemaRow<TSchema>, TColumns, TDynamic>
    : never;

/**
 * A streamed table with `groupBy`: it takes rows, but its label and subtotal rows are not records,
 * so it has no chart marks and no pivot. Block KPIs read its record rows: `table.column("total")`.
 */
export type WorkbookGroupedTableStream<
  TRow extends object,
  // oxlint-disable-next-line typescript/no-explicit-any -- as in WorkbookTableStream
  TColumns = any,
> = Pick<WorkbookTableStream<TRow>, "commit" | "commitPages"> & BlockTable<TColumns, TRow>;

/** What the chart registry keeps of a table: its columns, or a mark that it is grouped. */
type TableChartShapeOf<TSchema, TSelection, TInput> = TInput extends { groupBy: unknown }
  ? GroupedChartTableShape<
      ChartTableShapeOf<TSchema, TSelection>["columns"],
      SchemaRecordOf<TSchema>
    >
  : ChartTableShapeOf<TSchema, TSelection>;

export interface WorkbookSheetStream {
  /** The sheet's name, as given to `workbook.sheet()`. */
  readonly sheetName: string;
  table<
    TSchema extends AnySchemaDefinition,
    const TSelection extends TableSelection<SchemaSelectableIds<TSchema>> | undefined = undefined,
    const TInput = unknown,
    const TBound = unknown,
  >(
    id: string,
    options: WorkbookStreamTablesField<TSchema, TBound> &
      WorkbookStreamResolvedTableOptions<TSchema, TSelection> &
      TableOptionKeys<TInput, TSchema, StreamTableKeys, StreamExcelTableKeys> & {
        schema: TSchema;
      },
  ): Promise<StreamTableOf<TSchema, TSelection, TInput>>;
  /**
   * Adds a native Excel chart built from marks of streamed tables, written when the workbook
   * is finalized. Charts can read tables of any sheet of the same workbook.
   *
   * @example
   * const sales = await workbook.sheet("Sales").table("sales", { schema });
   * workbook.sheet("Dashboard").chart("revenue", {
   *   marks: [sales.line({ x: "month", y: "revenue" })],
   * });
   */
  chart<
    const TMarks extends readonly [ChartMark<any, any>, ...ChartMark<any, any>[]],
    const TSpec = unknown,
  >(
    id: string,
    spec: ChartSpec<TMarks> & ChartSpecGuard<TMarks> & ChartSpecKeys<TSpec>,
  ): WorkbookSheetStream;
  /**
   * Adds a native Excel pivot table over a streamed table. Declare it before committing rows to
   * that table: rows are tallied as they arrive. Returns the pivot's marks for `sheet.chart`.
   *
   * @example
   * const sales = await workbook.sheet("Sales").table("sales", { schema });
   * const byRegion = workbook.sheet("Analysis").pivot("byRegion", sales.pivot({
   *   rows: ["region"], values: { revenue: "sum" },
   * }));
   */
  pivot<TShape extends PivotShape>(
    id: string,
    spec: PivotSpec<TShape>,
  ): PivotChartSource<TShape["pie"]>;
  /**
   * Adds report chrome: a logo, a title, a subtitle, label and value lines, and KPIs. It is written
   * when the workbook is finalized, so a block above a streamed table knows its final rows. A KPI
   * over a streamed table (`sales.column("revenue").sum()`) totals rows as they are committed, so
   * declare the block before committing rows to that table.
   *
   * @example
   * const sales = await sheet.table("sales", { schema });
   * sheet.block("head", {
   *   place: { above: "sales" },
   *   title: "Sales",
   *   kpis: [{ label: "Revenue", value: sales.column("revenue").sum(), format: "#,##0" }],
   * });
   * await sales.commitPages(source);
   */
  block<const TSpec = unknown, const TFields = readonly [], const TKpis = readonly []>(
    id: string,
    spec: CheckedBlockSpec<string, TSpec, TFields, TKpis>,
  ): WorkbookSheetStream;
}

/**
 * `[Symbol.asyncDispose]()` when the TypeScript lib declares `Symbol.asyncDispose` (`lib: ["esnext"]`,
 * `esnext.disposable` or `@types/node`), so `await using` type-checks; nothing otherwise.
 */
export type WorkbookStreamAsyncDisposable = typeof Symbol extends {
  readonly asyncDispose: infer TKey extends symbol;
}
  ? { [K in TKey]: () => Promise<void> }
  : object;

/**
 * A streaming workbook. With `await using workbook = createWorkbookStream()`, leaving the scope
 * before an output method has started (a commit threw, the request was aborted) removes the
 * temporary spool files, like `dispose()`. Once an output method has started, the output cleans up
 * when it finishes or fails, so returning `new Response(workbook.toReadableStream())` from inside
 * the scope is safe.
 */
export interface WorkbookStream extends WorkbookStreamAsyncDisposable {
  sheet(name: string, options?: WorkbookStreamSheetOptions): WorkbookSheetStream;
  /** Closes the tables and removes the temporary spool files. Safe to call more than once. */
  dispose(): Promise<void>;
  writeToFile(filePath: string): Promise<void>;
  pipeTo(stream: WritableStream<Uint8Array>): Promise<void>;
  pipeToNode(stream: NodeWritableLike): Promise<void>;
  toReadableStream(): ReadableStream<Uint8Array>;
  toNodeReadable(): NodeReadableLike;
}

const XLSX_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const nodeProtocol = "node:";

function importNodeFs() {
  return import(`${nodeProtocol}fs`) as Promise<typeof import("node:fs")>;
}

function importNodeFsPromises() {
  return import(`${nodeProtocol}fs/promises`) as Promise<typeof import("node:fs/promises")>;
}

function importNodeOs() {
  return import(`${nodeProtocol}os`) as Promise<typeof import("node:os")>;
}

function importNodePath() {
  return import(`${nodeProtocol}path`) as Promise<typeof import("node:path")>;
}

/**
 * What an abandoned stream workbook leaves open: the spool files' descriptors and its temp
 * directory. Shared with the spools, so it never holds the workbook itself.
 */
interface SpoolCleanup {
  directory?: string;
  descriptors: Set<number>;
}

/** Node's synchronous `fs`, for the cleanup of a workbook that was garbage-collected. */
function syncFileSystem() {
  const processLike = (globalThis as { process?: { getBuiltinModule?: (name: string) => unknown } })
    .process;
  try {
    return processLike?.getBuiltinModule?.("node:fs") as typeof import("node:fs") | undefined;
  } catch {
    return undefined;
  }
}

/**
 * Closes the spool files and removes the temp directory of a stream workbook that was dropped
 * without dispose(), for example after an error in a request handler, once it is garbage-collected.
 */
const abandonedSpools =
  typeof FinalizationRegistry === "function"
    ? new FinalizationRegistry<SpoolCleanup>((cleanup) => {
        const fs = syncFileSystem();
        if (!fs) return;
        for (const descriptor of cleanup.descriptors) {
          try {
            fs.closeSync(descriptor);
          } catch {
            // Already closed.
          }
        }
        cleanup.descriptors.clear();
        if (cleanup.directory) {
          try {
            fs.rmSync(cleanup.directory, { recursive: true, force: true });
          } catch {
            // Nothing more can be done here.
          }
        }
      })
    : undefined;

/**
 * A table's rows on disk. The file is kept open by a plain descriptor rather than a FileHandle:
 * Node closes a FileHandle it garbage-collects, and Node 26 treats that as an error that ends the
 * process. An abandoned workbook's descriptors are closed by {@link abandonedSpools}.
 */
class LazyFileSheetSpool implements StreamSheetSpool {
  private descriptorPromise: Promise<number> | undefined;
  private closed = false;

  constructor(
    private readonly filePath: string,
    private readonly cleanup: SpoolCleanup,
  ) {}

  private async descriptor() {
    // "wx" fails if the file already exists, so no other path can reuse this spool file.
    this.descriptorPromise ??= importNodeFs().then(
      (fs) =>
        new Promise<number>((resolve, reject) =>
          fs.open(this.filePath, "wx", (error, descriptor) => {
            if (error) reject(error);
            else {
              this.cleanup.descriptors.add(descriptor);
              resolve(descriptor);
            }
          }),
        ),
    );
    return await this.descriptorPromise;
  }

  async append(chunk: Uint8Array) {
    const descriptor = await this.descriptor();
    const fs = await importNodeFs();
    await writeFileChunk(
      {
        write: (buffer, offset, length, position) =>
          new Promise((resolve, reject) =>
            fs.write(descriptor, buffer, offset, length, position, (error, bytesWritten) =>
              error ? reject(error) : resolve({ bytesWritten }),
            ),
          ),
      },
      chunk,
    );
  }

  async *read(): AsyncIterable<Uint8Array> {
    // Make sure the file exists even when nothing was appended.
    await this.descriptor();
    const fs = await importNodeFs();
    const stream = fs.createReadStream(this.filePath);

    for await (const chunk of stream) {
      yield chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
    }
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    const descriptor = await this.descriptor();
    const fs = await importNodeFs();
    await new Promise<void>((resolve, reject) =>
      fs.close(descriptor, (error) => (error ? reject(error) : resolve())),
    );
    this.cleanup.descriptors.delete(descriptor);
  }
}

/**
 * Whether `node:fs` can be loaded: `process.getBuiltinModule` where the runtime has it (Node 22.3+,
 * Bun, Deno), otherwise a Node-compatible `process.versions.node`. Browsers have neither.
 */
function hasNodeFileSystem() {
  const processLike = (
    globalThis as {
      process?: { getBuiltinModule?: (name: string) => unknown; versions?: { node?: unknown } };
    }
  ).process;
  if (typeof processLike?.getBuiltinModule === "function") {
    try {
      return processLike.getBuiltinModule("node:fs") !== undefined;
    } catch {
      return false;
    }
  }
  return typeof processLike?.versions?.node === "string";
}

class LazyFileSpoolFactory implements StreamSpoolFactory {
  private directoryPromise: Promise<string> | undefined;
  private fileCount = 0;
  private readonly cleanup: SpoolCleanup = { descriptors: new Set() };

  constructor(private readonly baseDirectory: string | undefined) {
    // The factory is only reachable from its workbook: once it is collected, so is the workbook.
    abandonedSpools?.register(this, this.cleanup, this);
  }

  // Every workbook gets its own directory (mode 0700) so two exports never share spool files.
  private async resolveDirectory() {
    this.directoryPromise ??= (async () => {
      const [fsp, os, path] = await Promise.all([
        importNodeFsPromises(),
        importNodeOs(),
        importNodePath(),
      ]).catch((cause) => {
        throw new Error(
          'tempStorage: "file" needs node:fs, which this runtime does not have. Use tempStorage: "memory", the default where node:fs is missing.',
          { cause },
        );
      });
      const base = this.baseDirectory ?? os.tmpdir();
      if (this.baseDirectory) await fsp.mkdir(base, { recursive: true });
      const directory = await fsp.mkdtemp(path.join(base, "typed-xlsx-"));
      this.cleanup.directory = directory;
      return directory;
    })();

    return await this.directoryPromise;
  }

  async create(_sheetName: string): Promise<StreamSheetSpool> {
    const directory = await this.resolveDirectory();
    const path = await importNodePath();
    this.fileCount += 1;
    return new LazyFileSheetSpool(
      path.join(directory, `table-${this.fileCount}.spool`),
      this.cleanup,
    );
  }

  async dispose() {
    abandonedSpools?.unregister(this);
    if (!this.directoryPromise) return;
    const directory = await this.directoryPromise.catch(() => undefined);
    if (!directory) return;
    const fsp = await importNodeFsPromises();
    await fsp.rm(directory, { recursive: true, force: true });
  }
}

class LazyFileWorkbookSink implements StreamWorkbookSink {
  private handlePromise:
    | Promise<{ handle: import("node:fs/promises").FileHandle; tempPath: string }>
    | undefined;
  private settled = false;

  constructor(private readonly filePath: string) {}

  // The workbook is written next to the target and renamed on success, so a failed export
  // never truncates or replaces the file that was there before.
  private async open() {
    this.handlePromise ??= (async () => {
      const [fsp, path] = await Promise.all([importNodeFsPromises(), importNodePath()]).catch(
        (cause) => {
          throw new Error(
            "writeToFile() needs a filesystem (node:fs). In browsers and Workers use await toBlob() or toReadableStream().",
            { cause },
          );
        },
      );
      await fsp.mkdir(path.dirname(this.filePath), { recursive: true });
      const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      const tempPath = `${this.filePath}.${suffix}.tmp`;
      return { handle: await fsp.open(tempPath, "wx"), tempPath };
    })();
    return await this.handlePromise;
  }

  async write(chunk: Uint8Array) {
    const { handle } = await this.open();
    await writeFileChunk(handle, chunk);
  }

  async close() {
    const { handle, tempPath } = await this.open();
    const fsp = await importNodeFsPromises();
    await handle.close();
    await fsp.rename(tempPath, this.filePath);
    this.settled = true;
  }

  async abort(_error: Error) {
    if (this.settled || !this.handlePromise) return;
    this.settled = true;
    const opened = await this.handlePromise.catch(() => undefined);
    if (!opened) return;
    const fsp = await importNodeFsPromises();
    await opened.handle.close().catch(() => undefined);
    await fsp.rm(opened.tempPath, { force: true });
  }
}

class PublicWorkbookSheet implements WorkbookSheet<any, any> {
  constructor(
    private readonly sheetBuilder: ReturnType<BufferedWorkbookBuilder["sheet"]>,
    private readonly workbook: PublicWorkbook,
  ) {}

  table<
    TSchema extends AnySchemaDefinition,
    const TSelection extends TableSelection<SchemaSelectableIds<TSchema>> | undefined = undefined,
  >(id: string, input: WorkbookTableOptions<TSchema, TSelection>): any {
    this.sheetBuilder.table(id, input);
    return this;
  }

  chart(id: string, build: (args: { refs: ChartRefs<any, string> }) => ChartSpec): any {
    this.sheetBuilder.chart(id, build);
    return this;
  }

  pivot(id: string, build: (args: { refs: ChartRefs<any, string> }) => PivotSpec): any {
    this.sheetBuilder.pivot(id, build);
    return this;
  }

  block(id: string, build: (args: { refs: any; fx: any }) => BlockSpec): any {
    this.sheetBuilder.block(id, build);
    return this;
  }

  sheet(name: string, options?: WorkbookSheetOptions): any {
    return this.workbook.sheet(name, options);
  }

  toUint8Array() {
    return this.workbook.toUint8Array();
  }

  toUint8ArraySync() {
    return this.workbook.toUint8ArraySync();
  }

  toBuffer() {
    return this.workbook.toBuffer();
  }

  toBlob() {
    return this.workbook.toBlob();
  }

  async writeToFile(filePath: string) {
    await this.workbook.writeToFile(filePath);
  }
}

class PublicWorkbook implements Workbook {
  private readonly workbook: BufferedWorkbookBuilder;

  // `features` has no default: a default here would put every optional feature in every bundle.
  constructor(options: WorkbookOptions, features: BufferedFeatures) {
    this.workbook = BufferedWorkbookBuilder.create({
      protection: options.protection,
      textOverflow: options.textOverflow,
      formulaValues: options.formulaValues,
      timeZone: options.timeZone,
      properties: options.properties,
      features,
    });
  }

  sheet<const TName extends string>(
    name: TName,
    options?: WorkbookSheetOptions,
  ): WorkbookSheet<ChartBookAddSheet<EmptyChartBook, TName>, TName> {
    const sheetBuilder = this.workbook.sheet(name);
    if (options) {
      sheetBuilder.options(options);
    }

    // The runtime sheet is untyped; the chain's registry only exists at the type level.
    return new PublicWorkbookSheet(sheetBuilder, this) as never;
  }

  async toUint8Array() {
    return await this.workbook.buildXlsxAsync();
  }

  toUint8ArraySync() {
    if (!resolveSyncDeflate()) {
      throw new Error(
        "toUint8ArraySync() needs node:zlib, which this runtime does not have. Use await toUint8Array() or await toBlob() in browsers and Workers.",
      );
    }
    return this.workbook.buildXlsx();
  }

  toBuffer() {
    if (typeof (globalThis as { Buffer?: unknown }).Buffer === "undefined") {
      throw new Error(
        "toBuffer() needs Node's Buffer. Use await toUint8Array() or await toBlob() in browsers and Workers.",
      );
    }

    return Buffer.from(this.toUint8ArraySync()) as NodeBufferLike;
  }

  async toBlob() {
    const bytes = await this.workbook.buildXlsxAsync();

    return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: XLSX_CONTENT_TYPE });
  }

  async writeToFile(filePath: string) {
    // Built first: a workbook that fails to build never touches the target.
    const bytes = await this.toUint8Array();
    // Same path as the stream builder: parent folders created, written to a temp file next to the
    // target and renamed on success, the temp file removed on failure.
    const sink = new LazyFileWorkbookSink(filePath);
    try {
      await sink.write(bytes);
      await sink.close();
    } catch (error) {
      await sink.abort(error instanceof Error ? error : new Error(String(error)));
      throw error;
    }
  }
}

function createWorkbookTableStream<TRow extends object>(
  table: { commit(batch: WorkbookCommitBatch<TRow>): Promise<void> },
  sheetName: string,
  tableId: string,
): WorkbookTableStream<TRow, any, any> {
  const chartTable = createChartTable(sheetName, tableId);
  // KPI formulas name the table by sheet and id; `sheet.block()` finds it by that name.
  const kpiTable = createBlockTable(blockTableName(sheetName, tableId));
  const handle: WorkbookTableStream<TRow, any, any> = {
    ...chartTable,
    column: kpiTable.column,
    lookup: kpiTable.lookup,
    summary: kpiTable.summary,
    reduce: kpiTable.reduce,
    pivot: (options: never) =>
      Object.assign(chartTable.pivot(options), { [STREAM_PIVOT_SOURCE]: table }) as never,
    async commit(batch: WorkbookCommitBatch<TRow>) {
      await table.commit(batch);
    },
    // Goes through the handle's own `commit`, so each page gets exactly its semantics.
    commitPages(source: never, options?: CommitPagesOptions) {
      return commitPages<TRow>((rows) => handle.commit({ rows }), source, options);
    },
  };
  // A streamed table binds itself in the `tables` option of the tables that read it.
  return withTableSource(handle, table);
}

class WorkbookSheetStreamAdapter implements WorkbookSheetStream {
  constructor(private readonly sheetBuilder: ReturnType<StreamWorkbookBuilder["sheet"]>) {}

  get sheetName() {
    return this.sheetBuilder.sheetName;
  }

  async table<
    TSchema extends AnySchemaDefinition,
    const TSelection extends TableSelection<SchemaSelectableIds<TSchema>> | undefined = undefined,
  >(id: string, options: WorkbookStreamResolvedTableOptions<TSchema, TSelection>): Promise<any> {
    const table = await this.sheetBuilder.table(id, options);
    return createWorkbookTableStream<SchemaRow<TSchema>>(table, this.sheetBuilder.sheetName, id);
  }

  chart(id: string, spec: ChartSpec): WorkbookSheetStream {
    this.sheetBuilder.chart(id, spec);
    return this;
  }

  pivot(id: string, spec: PivotSpec): any {
    return this.sheetBuilder.pivot(id, spec);
  }

  block(id: string, spec: BlockSpec): WorkbookSheetStream {
    this.sheetBuilder.block(id, spec);
    return this;
  }
}

// Read at call time: runtimes without explicit resource management have no such symbol.
function asyncDisposeSymbol() {
  return (Symbol as { asyncDispose?: symbol }).asyncDispose;
}

class PublicWorkbookStream implements WorkbookStream {
  private readonly workbook: StreamWorkbookBuilder;
  private outputStarted = false;
  // Assigned in the constructor, only where the runtime has Symbol.asyncDispose.
  declare [Symbol.asyncDispose]: () => Promise<void>;

  constructor(options: WorkbookStreamOptions = {}) {
    const disposeSymbol = asyncDisposeSymbol();
    if (disposeSymbol) {
      Object.defineProperty(this, disposeSymbol, {
        value: () => this.disposeUnlessOutputStarted(),
        configurable: true,
      });
    }

    const tempStorage = options.tempStorage ?? (hasNodeFileSystem() ? "file" : "memory");
    const spoolFactory =
      tempStorage === "memory"
        ? new MemorySpoolFactory()
        : new LazyFileSpoolFactory(options.tempDirectory);
    const stringMode = resolveStringMode(options);

    this.workbook = StreamWorkbookBuilder.create({
      spoolFactory,
      stringMode,
      protection: options.protection,
      textOverflow: options.textOverflow,
      formulaValues: options.formulaValues,
      timeZone: options.timeZone,
      properties: options.properties,
      compressSpool: true,
    });
  }

  sheet(name: string, options?: WorkbookStreamSheetOptions) {
    return new WorkbookSheetStreamAdapter(this.workbook.sheet(name, options));
  }

  async dispose() {
    await this.workbook.dispose();
  }

  // An output that has started owns cleanup: it releases the spool when it finishes or fails.
  private async disposeUnlessOutputStarted() {
    if (this.outputStarted) return;
    await this.workbook.dispose();
  }

  async writeToFile(filePath: string) {
    await this.finalizeWith(new LazyFileWorkbookSink(filePath));
  }

  async pipeTo(stream: WritableStream<Uint8Array>) {
    await this.finalizeWith(new WebWritableWorkbookSink(stream));
  }

  async pipeToNode(stream: NodeWritableLike) {
    await this.finalizeWith(new NodeWritableWorkbookSink(stream));
  }

  toReadableStream() {
    const byteStream = this.createByteStreamOutput();
    return byteStream.toReadableStream();
  }

  toNodeReadable() {
    const byteStream = new WorkbookByteStream();
    const readable = byteStream.toNodeReadable();
    this.startOutput(byteStream).catch((error) => {
      byteStream.abort(error instanceof Error ? error : new Error(String(error)));
    });
    return readable;
  }

  private createByteStreamOutput() {
    const byteStream = new WorkbookByteStream();
    this.startOutput(byteStream).catch((error) => {
      byteStream.abort(error instanceof Error ? error : new Error(String(error)));
    });
    return byteStream;
  }

  private async finalizeWith(sink: StreamWorkbookSink) {
    await this.startOutput(sink);
  }

  private async startOutput(sink: StreamWorkbookSink) {
    if (this.outputStarted) {
      throw new Error("Workbook stream output has already started.");
    }

    this.outputStarted = true;
    try {
      await this.workbook.finish(sink);
    } catch (error) {
      const failure = error instanceof Error ? error : new Error(String(error));
      await Promise.allSettled([this.workbook.dispose(), abortSink(sink, failure)]);
      throw error;
    }
  }
}

// A failed export must end the output with the error: closing it would hand readers a truncated file.
async function abortSink(sink: StreamWorkbookSink, error: Error) {
  if (sink.abort) {
    await sink.abort(error);
    return;
  }

  await sink.close();
}

export function createExcelSchema<T extends object>(): SchemaBuilder<T>;
export function createExcelSchema<T extends object, TContext extends object>(): SchemaBuilder<
  T,
  never,
  never,
  never,
  TContext
>;
export function createExcelSchema<T extends object>(options: { mode: "report" }): SchemaBuilder<T>;
export function createExcelSchema<T extends object, TContext extends object>(options: {
  mode: "report";
}): SchemaBuilder<T, never, never, never, TContext>;
export function createExcelSchema<T extends object>(options: {
  mode: "excel-table";
}): ExcelTableSchemaBuilder<T>;
export function createExcelSchema<T extends object, TContext extends object>(options: {
  mode: "excel-table";
}): ExcelTableSchemaBuilder<T, never, never, never, TContext>;
export function createExcelSchema<
  T extends object,
  TContext extends SchemaContext = unknown,
>(options?: { mode: SchemaKind }) {
  return options?.mode === "excel-table"
    ? ExcelTableSchemaBuilder.create<T, TContext>()
    : SchemaBuilder.create<T, TContext>();
}

/**
 * Starts a column set: columns defined once and added to schemas with `.columns(set)`, such as
 * audit timestamps or money columns. `T` is the part of the row the set reads, and `TContext` the
 * context fields it reads; a schema can use the set when its row and context have them. Formulas
 * in a set can reference the set's own earlier columns. Pass `{ mode: "excel-table" }` for a set
 * used in Excel table schemas.
 */
export function defineColumns<T extends object>(): SchemaBuilder<T>;
export function defineColumns<T extends object, TContext extends object>(): SchemaBuilder<
  T,
  never,
  never,
  never,
  TContext
>;
export function defineColumns<T extends object>(options: { mode: "report" }): SchemaBuilder<T>;
export function defineColumns<T extends object, TContext extends object>(options: {
  mode: "report";
}): SchemaBuilder<T, never, never, never, TContext>;
export function defineColumns<T extends object>(options: {
  mode: "excel-table";
}): ExcelTableSchemaBuilder<T>;
export function defineColumns<T extends object, TContext extends object>(options: {
  mode: "excel-table";
}): ExcelTableSchemaBuilder<T, never, never, never, TContext>;
export function defineColumns<
  T extends object,
  TContext extends SchemaContext = unknown,
>(options?: { mode: SchemaKind }) {
  return options?.mode === "excel-table"
    ? ExcelTableSchemaBuilder.create<T, TContext>()
    : SchemaBuilder.create<T, TContext>();
}

export function createWorkbook(options?: WorkbookOptions): Workbook {
  return new PublicWorkbook(options ?? {}, fullBufferedFeatures);
}

/** `createWorkbook()` of `typed-xlsx/core`: no charts, pivot tables or sparkline columns. */
export function createCoreWorkbook(options?: WorkbookOptions): CoreWorkbook {
  return new PublicWorkbook(options ?? {}, {}) as CoreWorkbook;
}

export function createWorkbookStream(options?: WorkbookStreamOptions): WorkbookStream {
  return new PublicWorkbookStream(options);
}

function resolveStringMode(options: WorkbookStreamOptions): WorkbookStreamStringMode {
  if ("memoryProfile" in options) {
    throw new Error(
      'createWorkbookStream(): `memoryProfile` was removed in 6.0. Use `strings`: "balanced" is "auto", "low-memory" is "inline", "compact-file" is "shared".',
    );
  }
  return options.strings ?? "auto";
}
