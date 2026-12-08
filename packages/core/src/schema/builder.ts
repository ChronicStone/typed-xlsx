import { assertColumnWidths } from "../workbook/internal/limits";
import type { TimeZone } from "../time-zone";
import type { HeaderNoteInput, NoteInput } from "../notes/types";
import type { RichText } from "../rich-text";
import { resolveAccessor, type Accessor, type AccessorValue } from "../core/accessor";
import type { Path } from "../core/path";
import type {
  AllowedKeys,
  CheckColors,
  ErrorMessage,
  JoinUnion,
  OptionKeys,
  ValidateAccessor,
} from "../core/type-errors";
import {
  normalizeConditionalStyleInput,
  type ConditionalStyleInput,
  type ConditionalStyleRule,
} from "../styles/conditional-types";
import {
  assertVisualFormatOptions,
  type ColorScaleOptions,
  type DataBarOptions,
  type IconSetInput,
  type IconSetName,
} from "../styles/visual-formats";
import type { SpreadsheetTheme } from "../styles/theme";
import type { CellStyle } from "../styles/types";
import { reuseCellStyle, withCellControl } from "../styles/internal";
import { deepMerge } from "../styles/merge";
import type { LazyText } from "../text";
import type { ValidationInput } from "../validation/types";
import {
  normalizeSparklineInput,
  type ResolvedSparklineDefinition,
  type SparklineDefinition,
  type SparklineInput,
  type SparklineType,
} from "../sparkline/types";
import type {
  ImageColumnSource,
  ImageFit,
  ImageMediaType,
  ImagePadding,
  ImageSize,
  ImageSourceValue,
  ImageUrlSourceValue,
} from "../image/types";
import { normalizeSummaryInput } from "../summary/builder";
import type { FormulaTables, NoFormulaTables } from "../formula/tables";
import type { ChartTableShapeOf } from "../chart/types";
import type { SummaryInput } from "../summary/builder";
import type {
  FormulaCondition,
  FormulaOperand,
  FormulaColumnRefs,
  FormulaFunctions,
  FormulaRefs,
  FormulaRowContext,
  FormulaScalarRowContext,
  FormulaValue,
} from "../formula/expr";

export type PrimitiveCellValue = string | number | boolean | Date | null | undefined;
/** What a column writes in a cell: a primitive or rich text, or one of them per sub-row. */
export type CellValue = PrimitiveCellValue | RichText | Array<PrimitiveCellValue | RichText>;
export type SchemaContext = unknown;
export type SchemaKind = "report" | "excel-table";
export type ColumnExpansion = "auto" | "single" | "expand";
export type SchemaTextContext<TContext extends SchemaContext = SchemaContext> = {
  ctx: TContext;
};

/**
 * The argument of a `style`, `format`, `transform`, hyperlink or note callback: the row's fields,
 * then `row`, `ctx`, `rowIndex` and the callback's own keys, which win over a row field with the
 * same name, as they do at runtime.
 */
type RowBoundContext<T extends object, TExtra extends object> = {
  [K in keyof T as K extends keyof TExtra ? never : K]: T[K];
} & TExtra;

export interface StructureConditionDefinition<TContext extends SchemaContext = SchemaContext> {
  ({ ctx }: { ctx: TContext }): boolean;
}

export interface RowTransformContext<
  T extends object,
  TValue = unknown,
  TContext extends SchemaContext = SchemaContext,
> {
  value: TValue;
  row: T;
  rowIndex: number;
  ctx: TContext;
}

export interface RowStyleContext<T extends object, TContext extends SchemaContext = SchemaContext> {
  row: T;
  rowIndex: number;
  subRowIndex: number;
  ctx: TContext;
}

export interface RowFormatContext<
  T extends object,
  TContext extends SchemaContext = SchemaContext,
> {
  row: T;
  rowIndex: number;
  subRowIndex: number;
  ctx: TContext;
}

export interface RowHyperlinkContext<
  T extends object,
  TContext extends SchemaContext = SchemaContext,
> {
  row: T;
  rowIndex: number;
  subRowIndex: number;
  ctx: TContext;
}

export interface RowImageContext<T extends object, TContext extends SchemaContext = SchemaContext> {
  row: T;
  rowIndex: number;
  subRowIndex: number;
  ctx: TContext;
}

export type BoundRowTransformContext<
  T extends object,
  TValue = unknown,
  TContext extends SchemaContext = SchemaContext,
> = RowBoundContext<T, RowTransformContext<T, TValue, TContext>>;

export type BoundRowStyleContext<
  T extends object,
  TContext extends SchemaContext = SchemaContext,
> = RowBoundContext<T, RowStyleContext<T, TContext>>;

export type BoundRowFormatContext<
  T extends object,
  TContext extends SchemaContext = SchemaContext,
> = RowBoundContext<T, RowFormatContext<T, TContext>>;

export type BoundRowHyperlinkContext<
  T extends object,
  TContext extends SchemaContext = SchemaContext,
> = RowBoundContext<T, RowHyperlinkContext<T, TContext>>;

export type BoundRowImageContext<
  T extends object,
  TContext extends SchemaContext = SchemaContext,
> = RowBoundContext<T, RowImageContext<T, TContext>>;

export type FormulaFn<
  TPrevColumnId extends string,
  TGroupId extends string = never,
  TDynamicId extends string = never,
  TContext extends SchemaContext = SchemaContext,
  TBooleanColumnId extends TPrevColumnId = never,
  TRowContext = FormulaRowContext<TPrevColumnId, TGroupId | TDynamicId>,
  TTables = NoFormulaTables,
> = (context: {
  row: TRowContext;
  refs: FormulaColumnRefs<TPrevColumnId, TGroupId | TDynamicId, TBooleanColumnId> &
    FormulaRefs<TPrevColumnId, TGroupId, TDynamicId, TBooleanColumnId>;
  fx: FormulaFunctions<TPrevColumnId, TGroupId | TDynamicId>;
  ctx: TContext;
  /** The tables the schema declared with `.uses()`, bound to tables of the workbook. */
  tables: FormulaTables<TTables, TPrevColumnId, TGroupId | TDynamicId>;
}) => FormulaValue<TPrevColumnId, TGroupId | TDynamicId>;

export type TransformFn<
  T extends object,
  TValue = unknown,
  TContext extends SchemaContext = SchemaContext,
> = (context: BoundRowTransformContext<T, TValue, TContext>) => CellValue;

export type FormatFn<T extends object, TContext extends SchemaContext = SchemaContext> = (
  context: BoundRowFormatContext<T, TContext>,
) => string | undefined;

export type StyleFn<T extends object, TContext extends SchemaContext = SchemaContext> = (
  context: BoundRowStyleContext<T, TContext>,
) => CellStyle | undefined;

/**
 * Style for whole body rows, set once per schema with `.rows()`. Title, header and summary rows
 * are not covered.
 */
export interface SchemaRowsDefinition<
  T extends object,
  TContext extends SchemaContext = SchemaContext,
  TColumnId extends string = string,
  TScopeId extends string = string,
> {
  /**
   * Style of every cell in the row, computed when the file is built: a fixed style, or one per row
   * from the same arguments as a column's `style`. A column's own `style` and `format` win over it,
   * property by property, so a money format survives a row fill.
   */
  style?: CellStyle | StyleFn<T, TContext>;
  /**
   * Rules Excel evaluates live, written once for the whole table: a reference such as
   * `refs.column("status")` is fixed on its column and moves with the row (`$B2`). A column's own
   * `conditionalStyle` wins over these rules.
   */
  conditionalStyle?: ConditionalStyleInput<TColumnId, TScopeId>;
}

/** `.rows()` as stored on a built schema. */
export interface ResolvedSchemaRows<
  T extends object,
  TContext extends SchemaContext = SchemaContext,
> {
  style?: CellStyle | StyleFn<T, TContext>;
  conditionalStyle?: ConditionalStyleRule<string, string>[];
}

type FormulaLikeReference<TCurrentColumnId extends string, TColumnId extends string> =
  | TColumnId
  | TCurrentColumnId;

/**
 * How a link is written:
 *
 * - `"auto"` (default): a worksheet hyperlink while the sheet holds fewer than 65,530 of them
 *   (Excel's limit), then a `HYPERLINK()` formula cell.
 * - `"link"`: always a worksheet hyperlink; throws past 65,530 on one sheet.
 * - `"formula"`: always a `HYPERLINK("<target>", <value>)` formula cell, with no count limit; its target must fit HYPERLINK()'s 255 characters. A formula
 *   link has no tooltip and shows rich text as plain text.
 */
export type HyperlinkMode = "auto" | "link" | "formula";

export interface HyperlinkDefinition<TContext = void> {
  target: string;
  tooltip?: LazyText<TContext>;
  style?: CellStyle;
  /** @defaultValue "auto" */
  as?: HyperlinkMode;
}

export type HyperlinkInput<T extends object, TContext extends SchemaContext = SchemaContext> =
  | string
  | HyperlinkDefinition<BoundRowHyperlinkContext<T, TContext>>
  | null
  | ((
      context: BoundRowHyperlinkContext<T, TContext>,
    ) => string | HyperlinkDefinition<BoundRowHyperlinkContext<T, TContext>> | null | undefined);

export type BadgeSourceValue = PrimitiveCellValue | PrimitiveCellValue[];
export type CheckboxValue = boolean | null | undefined;
export type CheckboxSourceValue = CheckboxValue | CheckboxValue[];

export type BadgeVariantLabelContext<
  T extends object,
  TValue = unknown,
  TContext extends SchemaContext = SchemaContext,
> = BoundRowTransformContext<T, TValue, TContext>;

export type BadgeVariantLabel<
  T extends object,
  TValue = unknown,
  TContext extends SchemaContext = SchemaContext,
> = string | ((context: BadgeVariantLabelContext<T, TValue, TContext>) => string | undefined);

export type ImageMediaTypeInput<T extends object, TContext extends SchemaContext = SchemaContext> =
  | ImageMediaType
  | ((context: BoundRowImageContext<T, TContext>) => ImageMediaType | undefined);

export type ImageAltInput<T extends object, TContext extends SchemaContext = SchemaContext> =
  | LazyText
  | Path<T>
  | ((context: BoundRowImageContext<T, TContext>) => string | undefined);

export interface ImageColumnDefinition<
  T extends object,
  TContext extends SchemaContext = SchemaContext,
> {
  source?: ImageColumnSource;
  mediaType?: ImageMediaTypeInput<T, TContext>;
  alt?: ImageAltInput<T, TContext>;
  size?: ImageSize;
  fit?: ImageFit;
  padding?: number | ImagePadding;
}

export interface BadgeVariantOptions<
  T extends object = any,
  TValue = unknown,
  TContext extends SchemaContext = SchemaContext,
> {
  label?: BadgeVariantLabel<T, TValue, TContext>;
  style?: CellStyle;
}

type BadgeVariantStyleDefinition = CellStyle & {
  label?: never;
  style?: never;
};

export type BadgeVariantDefinition<
  T extends object = any,
  TValue = unknown,
  TContext extends SchemaContext = SchemaContext,
> = BadgeVariantOptions<T, TValue, TContext> | BadgeVariantStyleDefinition;
type BadgeVariantItemValue<TValue> = TValue extends readonly (infer TItem)[]
  ? TItem
  : TValue extends (infer TItem)[]
    ? TItem
    : TValue;
type BadgeVariantKey<TValue> = TValue extends Date
  ? string
  : TValue extends string
    ? string extends TValue
      ? string
      : TValue
    : TValue extends number
      ? number extends TValue
        ? string
        : `${TValue}`
      : TValue extends boolean
        ? boolean extends TValue
          ? "false" | "true"
          : `${TValue}`
        : TValue extends null
          ? "null"
          : TValue extends undefined
            ? "undefined"
            : never;
type BadgeVariantKeys<TValue> = [BadgeVariantKey<BadgeVariantItemValue<TValue>>] extends [never]
  ? string
  : BadgeVariantKey<BadgeVariantItemValue<TValue>>;
export type BadgeVariants<
  TValue = BadgeSourceValue,
  T extends object = any,
  TContext extends SchemaContext = SchemaContext,
> = Record<
  BadgeVariantKeys<TValue>,
  BadgeVariantDefinition<T, BadgeVariantItemValue<TValue>, TContext>
>;

/**
 * `variants` next to a `defaultVariant`: any of the keys. A mapped type of its own rather than
 * `Partial<BadgeVariants>`: through `Partial`, a label callback got no contextual type when the
 * accessor is a function, so its `value` was `any`.
 */
type PartialBadgeVariants<
  TValue = BadgeSourceValue,
  T extends object = any,
  TContext extends SchemaContext = SchemaContext,
> = {
  [TKey in BadgeVariantKeys<TValue>]?: BadgeVariantDefinition<
    T,
    BadgeVariantItemValue<TValue>,
    TContext
  >;
};

export type BadgeColumnDefinition<
  TValue = BadgeSourceValue,
  T extends object = any,
  TContext extends SchemaContext = SchemaContext,
> =
  | {
      variants: BadgeVariants<TValue, T, TContext>;
      defaultVariant?: never;
    }
  | {
      variants?: PartialBadgeVariants<TValue, T, TContext>;
      defaultVariant: BadgeVariantDefinition<T, BadgeVariantItemValue<TValue>, TContext>;
    };

export interface CheckboxColumnDefinition {}

export type ColumnRendererType = "badge" | "checkbox" | "hyperlink" | "image" | "sparkline";

export type ExcelTableTotalsRowFunction =
  | "sum"
  | "average"
  | "count"
  | "countNums"
  | "min"
  | "max"
  | "stdDev"
  | "var";

export type ExcelTableTotalsRowDefinition<TContext extends SchemaContext = SchemaContext> =
  | { label: LazyText<SchemaTextContext<TContext>>; function?: never }
  | { function: ExcelTableTotalsRowFunction; label?: never };

export type ResolvedExcelTableTotalsRowDefinition =
  | { label: string; function?: never }
  | { function: ExcelTableTotalsRowFunction; label?: never };

export interface BaseSchemaNodeDefinition<
  _T extends object,
  TContext extends SchemaContext = SchemaContext,
> {
  id: string;
  header?: LazyText<SchemaTextContext<TContext>>;
  condition?: StructureConditionDefinition<TContext>;
}

type ColumnCellValue<TValue> = TValue extends readonly (infer TItem)[] ? TItem : TValue;

type AccessorCellValue<TAccessorValue, TTransformed> = [TTransformed] extends [never]
  ? ColumnCellValue<TAccessorValue>
  : ColumnCellValue<TTransformed>;

/**
 * Value a column writes into its cells, after `transform` and `defaultValue`. A default replaces
 * missing values, so a column with one is never blank: it can then be grouped by date in a pivot.
 */
export type AccessorColumnValue<TAccessorValue, TTransformed, TDefault> =
  | ([TDefault] extends [never]
      ? AccessorCellValue<TAccessorValue, TTransformed>
      : Exclude<AccessorCellValue<TAccessorValue, TTransformed>, null | undefined>)
  | TDefault;

/**
 * Value a formula column evaluates to. Arithmetic results and aggregates are numbers,
 * conditions are booleans, and literal results keep their own type.
 */
export type FormulaColumnValue<TResult> =
  TResult extends FormulaCondition<any, any>
    ? boolean
    : TResult extends string
      ? string
      : TResult extends boolean
        ? boolean
        : TResult extends number
          ? number
          : TResult extends FormulaOperand<any, any, infer TValue>
            ? unknown extends TValue
              ? number
              : TValue
            : number;

type WithColumnValue<TColumnValues, TId extends string, TValue> = TColumnValues & {
  [K in TId]: TValue;
};

type EmptyColumnValues = Record<never, never>;

/**
 * Where a column is shown, relative to a column, group or dynamic block declared before it at the
 * same level. It is still declared, and computed, after the columns its formula reads.
 */
export type ColumnPlacement<TId extends string = string> =
  | { before: TId; after?: never }
  | { after: TId; before?: never };

/**
 * The tables a schema reads (`.uses()`) ride along in its column values under this key, which no
 * column id can take. A schema that reads none keeps the exact types it had. A plain key rather
 * than a symbol: code that exports such a schema can emit declarations for it.
 */
type WithTables<TColumnValues, TTables> = TColumnValues & {
  readonly "~tables"?: TTables;
};
/** The tables of a schema's column values: `{}` when it reads none. */
type TablesOfValues<TColumnValues> = TColumnValues extends {
  readonly "~tables"?: infer TTables;
}
  ? unknown extends TTables
    ? NoFormulaTables
    : Exclude<TTables, undefined>
  : NoFormulaTables;

export interface ColumnDefinition<
  T extends object,
  TContext extends SchemaContext = SchemaContext,
  TAccessor extends Accessor<T, unknown, TContext> | Path<T> =
    | Accessor<T, unknown, TContext>
    | Path<T>,
  TPrevColumnId extends string = never,
  TGroupId extends string = never,
  TDynamicId extends string = never,
  TReference extends string = TPrevColumnId,
  TTables = NoFormulaTables,
> extends BaseSchemaNodeDefinition<T, TContext> {
  kind?: "column";
  type?: ColumnRendererType;
  accessor?: TAccessor;
  defaultValue?: CellValue;
  transform?: TransformFn<T, AccessorValue<T, TAccessor>, TContext>;
  format?: string | FormatFn<T, TContext>;
  style?: CellStyle | StyleFn<T, TContext>;
  hyperlink?: HyperlinkInput<T, TContext>;
  image?: ImageColumnDefinition<T, TContext>;
  conditionalStyle?: ConditionalStyleInput<TReference, TGroupId | TDynamicId>;
  /**
   * A bar in each body cell, sized by the cell's value (Excel's data bars). Numeric columns only.
   * Summary and totals rows are not covered.
   */
  dataBar?: DataBarOptions;
  /**
   * A fill that shades each body cell by its value, from the lowest to the highest (Excel's color
   * scales). Numeric columns only. Summary and totals rows are not covered.
   */
  colorScale?: ColorScaleOptions;
  /**
   * An icon in each body cell, chosen by the cell's value (Excel's icon sets). Numeric columns only.
   * Summary and totals rows are not covered.
   */
  iconSet?: IconSetInput;
  validation?: ValidationInput<
    TReference,
    TGroupId | TDynamicId,
    SchemaTextContext<TContext>,
    TTables
  >;
  sparkline?: SparklineInput<TPrevColumnId, TGroupId, TDynamicId>;
  headerStyle?: CellStyle;
  width?: number;
  autoWidth?: boolean;
  minWidth?: number;
  maxWidth?: number;
  summary?: SummaryInput<T, TContext, TPrevColumnId, TTables>;
  formula?: FormulaFn<
    TPrevColumnId,
    TGroupId,
    TDynamicId,
    TContext,
    never,
    FormulaRowContext<TPrevColumnId, TGroupId | TDynamicId>,
    TTables
  >;
  expansion?: ColumnExpansion;
  totalsRow?: ExcelTableTotalsRowDefinition<TContext>;
  /**
   * Note on the column's body cells, shown when the pointer rests on a cell: the same text on every
   * cell, or one per cell from `({ row, value }) => ...`. Return `undefined` for no note.
   */
  note?: NoteInput<T, TContext>;
  /** Note on the column's header cell. */
  headerNote?: HeaderNoteInput;
  /**
   * How this column's `Date` values are written, overriding the workbook's `timeZone`: `"utc"`,
   * `"local"`, or an IANA name such as `"Europe/Paris"`.
   */
  timeZone?: TimeZone;
  /**
   * Hides the column in Excel. Its cells are still written, so formulas, filters, summaries, charts
   * and pivots read them, and the reader can unhide it.
   */
  hidden?: boolean;
  /**
   * Shows the column before or after a column, group or dynamic block declared earlier at the same
   * level, such as a total placed before the columns it adds up. Formulas still read columns
   * declared before this one; their references point at the final positions.
   */
  place?: ColumnPlacement<TPrevColumnId | TGroupId | TDynamicId | (string & {})>;
  /**
   * Keeps Excel's "number stored as text" warning (the green triangle) on this column's text cells
   * that look like numbers. By default typed-xlsx turns it off for them, since text such as a
   * postcode or a SKU is text on purpose.
   */
  errorIndicator?: boolean;
}

type AccessorColumnInput<
  T extends object,
  TAccessor extends Accessor<T, unknown, TContext> | Path<T>,
  TReference extends string,
  TPrevColumnId extends string,
  TGroupId extends string,
  TDynamicId extends string,
  TContext extends SchemaContext,
  TTransformed = CellValue,
  TDefault = CellValue,
  TAccessorInput = TAccessor,
> = Omit<
  ColumnDefinition<T, TContext, TAccessor, TPrevColumnId, TGroupId, TDynamicId, TReference>,
  "id" | "accessor" | "image" | "sparkline" | "type" | "transform" | "defaultValue"
> & {
  accessor: TAccessorInput;
  formula?: never;
  transform?: (
    context: BoundRowTransformContext<T, AccessorValue<T, TAccessor>, TContext>,
  ) => TTransformed;
  defaultValue?: TDefault;
};

type FormulaFnArgs<
  TPrevColumnId extends string,
  TGroupId extends string,
  TDynamicId extends string,
  TContext extends SchemaContext,
  TBooleanColumnId extends TPrevColumnId,
  TRowContext = FormulaRowContext<TPrevColumnId, TGroupId | TDynamicId>,
  TTables = NoFormulaTables,
> = Parameters<
  FormulaFn<TPrevColumnId, TGroupId, TDynamicId, TContext, TBooleanColumnId, TRowContext, TTables>
>[0];

type SparklineRendererColumnInput<
  T extends object,
  TPrevColumnId extends string,
  TGroupId extends string,
  TDynamicId extends string,
  TContext extends SchemaContext,
> = Omit<
  ColumnDefinition<T, TContext, never, TPrevColumnId, TGroupId, TDynamicId, TPrevColumnId>,
  "id" | "accessor" | "image" | "sparkline" | "transform" | "formula" | "type"
> &
  Omit<SparklineDefinition<TPrevColumnId, TGroupId, TDynamicId>, "type"> & {
    accessor?: never;
    transform?: never;
    formula?: never;
    type: "sparkline";
    sparklineType?: SparklineType;
  };

type CheckboxRendererColumnInput<
  T extends object,
  TAccessor extends Accessor<T, CheckboxSourceValue, TContext> | Path<T>,
  TReference extends string,
  TPrevColumnId extends string,
  TGroupId extends string,
  TDynamicId extends string,
  TContext extends SchemaContext,
  TAccessorInput = TAccessor,
> = Omit<
  AccessorColumnInput<
    T,
    TAccessor,
    TReference,
    TPrevColumnId,
    TGroupId,
    TDynamicId,
    TContext,
    CellValue,
    CellValue,
    TAccessorInput
  >,
  "format" | "summary" | "transform" | "type"
> &
  CheckboxColumnDefinition & {
    type: "checkbox";
    format?: never;
    summary?: never;
    transform?: never;
  };

type BaseImageColumnInput<
  T extends object,
  TAccessor extends Accessor<T, unknown, TContext> | Path<T>,
  TReference extends string,
  TPrevColumnId extends string,
  TGroupId extends string,
  TDynamicId extends string,
  TContext extends SchemaContext,
  TAccessorInput = TAccessor,
> = Omit<
  ColumnDefinition<T, TContext, TAccessor, TPrevColumnId, TGroupId, TDynamicId, TReference>,
  | "accessor"
  | "colorScale"
  | "conditionalStyle"
  | "dataBar"
  | "iconSet"
  | "defaultValue"
  | "expansion"
  | "formula"
  | "format"
  | "hyperlink"
  | "id"
  | "image"
  | "sparkline"
  | "summary"
  | "totalsRow"
  | "transform"
  | "type"
  | "validation"
> & {
  type: "image";
  accessor: TAccessorInput;
  alt?: ImageAltInput<T, TContext>;
  size?: ImageSize;
  fit?: ImageFit;
  colorScale?: never;
  conditionalStyle?: never;
  dataBar?: never;
  iconSet?: never;
  defaultValue?: never;
  expansion?: never;
  formula?: never;
  format?: never;
  hyperlink?: never;
  sparkline?: never;
  summary?: never;
  totalsRow?: never;
  transform?: never;
  validation?: never;
};

type EmbeddedImageColumnInput<
  T extends object,
  TAccessor extends Accessor<T, ImageSourceValue, TContext> | Path<T>,
  TReference extends string,
  TPrevColumnId extends string,
  TGroupId extends string,
  TDynamicId extends string,
  TContext extends SchemaContext,
  TAccessorInput = TAccessor,
> = BaseImageColumnInput<
  T,
  TAccessor,
  TReference,
  TPrevColumnId,
  TGroupId,
  TDynamicId,
  TContext,
  TAccessorInput
> & {
  source?: "embed";
  mediaType?: ImageMediaTypeInput<T, TContext>;
  padding?: number | ImagePadding;
};

type UrlImageColumnInput<
  T extends object,
  TAccessor extends Accessor<T, ImageUrlSourceValue, TContext> | Path<T>,
  TReference extends string,
  TPrevColumnId extends string,
  TGroupId extends string,
  TDynamicId extends string,
  TContext extends SchemaContext,
  TAccessorInput = TAccessor,
> = BaseImageColumnInput<
  T,
  TAccessor,
  TReference,
  TPrevColumnId,
  TGroupId,
  TDynamicId,
  TContext,
  TAccessorInput
> & {
  source: "url";
  mediaType?: never;
  padding?: never;
};

type ImageColumnInput<
  T extends object,
  _TAccessor extends Accessor<T, ImageSourceValue | ImageUrlSourceValue, TContext> | Path<T>,
  TReference extends string,
  TPrevColumnId extends string,
  TGroupId extends string,
  TDynamicId extends string,
  TContext extends SchemaContext,
  TEmbeddedAccessorInput = any,
  TUrlAccessorInput = any,
> =
  | EmbeddedImageColumnInput<
      T,
      any,
      TReference,
      TPrevColumnId,
      TGroupId,
      TDynamicId,
      TContext,
      TEmbeddedAccessorInput
    >
  | UrlImageColumnInput<
      T,
      any,
      TReference,
      TPrevColumnId,
      TGroupId,
      TDynamicId,
      TContext,
      TUrlAccessorInput
    >;

type HyperlinkRendererColumnInput<
  T extends object,
  TAccessor extends Accessor<T, unknown, TContext> | Path<T>,
  TReference extends string,
  TPrevColumnId extends string,
  TGroupId extends string,
  TDynamicId extends string,
  TContext extends SchemaContext,
  TAccessorInput = TAccessor,
> = Omit<
  AccessorColumnInput<
    T,
    TAccessor,
    TReference,
    TPrevColumnId,
    TGroupId,
    TDynamicId,
    TContext,
    CellValue,
    CellValue,
    TAccessorInput
  >,
  "hyperlink" | "type"
> & {
  type: "hyperlink";
  target: HyperlinkInput<T, TContext>;
  tooltip?: LazyText<BoundRowHyperlinkContext<T, TContext>>;
  linkStyle?: CellStyle;
  /**
   * How the links are written; see {@link HyperlinkMode}. A target object's own `as` wins.
   *
   * @defaultValue "auto"
   */
  as?: HyperlinkMode;
  hyperlink?: never;
};

type ExcelTableAccessorColumnInput<
  T extends object,
  TAccessor extends Accessor<T, unknown, TContext> | Path<T>,
  TReference extends string,
  TPrevColumnId extends string,
  TGroupId extends string,
  TDynamicId extends string,
  TContext extends SchemaContext,
  TTransformed = PrimitiveCellValue,
  TDefault = PrimitiveCellValue,
  TAccessorInput = TAccessor,
> = Omit<
  ColumnDefinition<T, TContext, TAccessor, TPrevColumnId, TGroupId, TDynamicId, TReference>,
  "id" | "accessor" | "image" | "summary" | "defaultValue" | "sparkline" | "type" | "transform"
> & {
  accessor: TAccessorInput;
  defaultValue?: TDefault;
  summary?: never;
  transform?: (
    context: RowTransformContext<T, AccessorValue<T, TAccessor>, TContext>,
  ) => TTransformed;
  formula?: never;
};

type ExcelTableSparklineRendererColumnInput<
  T extends object,
  TPrevColumnId extends string,
  TGroupId extends string,
  TDynamicId extends string,
  TContext extends SchemaContext,
> = Omit<
  ColumnDefinition<T, TContext, never, TPrevColumnId, TGroupId, TDynamicId, TPrevColumnId>,
  | "accessor"
  | "defaultValue"
  | "formula"
  | "id"
  | "image"
  | "sparkline"
  | "summary"
  | "transform"
  | "type"
> &
  Omit<SparklineDefinition<TPrevColumnId, TGroupId, TDynamicId>, "type"> & {
    accessor?: never;
    defaultValue?: never;
    formula?: never;
    summary?: never;
    transform?: never;
    type: "sparkline";
    sparklineType?: SparklineType;
  };

type ExcelTableCheckboxRendererColumnInput<
  T extends object,
  TAccessor extends Accessor<T, CheckboxSourceValue, TContext> | Path<T>,
  TReference extends string,
  TPrevColumnId extends string,
  TGroupId extends string,
  TDynamicId extends string,
  TContext extends SchemaContext,
  TAccessorInput = TAccessor,
> = Omit<
  ExcelTableAccessorColumnInput<
    T,
    TAccessor,
    TReference,
    TPrevColumnId,
    TGroupId,
    TDynamicId,
    TContext,
    PrimitiveCellValue,
    PrimitiveCellValue,
    TAccessorInput
  >,
  "format" | "summary" | "transform" | "type"
> &
  CheckboxColumnDefinition & {
    type: "checkbox";
    format?: never;
    summary?: never;
    transform?: never;
  };

type ExcelTableImageColumnInput<
  T extends object,
  TAccessor extends Accessor<T, ImageSourceValue | ImageUrlSourceValue, TContext> | Path<T>,
  TReference extends string,
  TPrevColumnId extends string,
  TGroupId extends string,
  TDynamicId extends string,
  TContext extends SchemaContext,
  TEmbeddedAccessorInput = any,
  TUrlAccessorInput = any,
> = OmitEach<
  ImageColumnInput<
    T,
    TAccessor,
    TReference,
    TPrevColumnId,
    TGroupId,
    TDynamicId,
    TContext,
    TEmbeddedAccessorInput,
    TUrlAccessorInput
  >,
  "defaultValue" | "summary" | "totalsRow"
> & {
  defaultValue?: never;
  summary?: never;
  totalsRow?: never;
};

type ExcelTableHyperlinkRendererColumnInput<
  T extends object,
  TAccessor extends Accessor<T, PrimitiveCellValue, TContext> | Path<T>,
  TReference extends string,
  TPrevColumnId extends string,
  TGroupId extends string,
  TDynamicId extends string,
  TContext extends SchemaContext,
  TAccessorInput = TAccessor,
> = Omit<
  ExcelTableAccessorColumnInput<
    T,
    TAccessor,
    TReference,
    TPrevColumnId,
    TGroupId,
    TDynamicId,
    TContext,
    PrimitiveCellValue,
    PrimitiveCellValue,
    TAccessorInput
  >,
  "hyperlink" | "type"
> & {
  type: "hyperlink";
  target: HyperlinkInput<T, TContext>;
  tooltip?: LazyText<BoundRowHyperlinkContext<T, TContext>>;
  linkStyle?: CellStyle;
  /**
   * How the links are written; see {@link HyperlinkMode}. A target object's own `as` wins.
   *
   * @defaultValue "auto"
   */
  as?: HyperlinkMode;
  hyperlink?: never;
};

/**
 * Column kind a definition asks for: its `type`, else a value column when it has an accessor, else
 * a formula column when it has a formula. A definition with both is a value column, so the
 * misplaced `formula` is the key reported.
 */
type ColumnKindOf<TDef> = TDef extends { readonly type: "image"; readonly source: "url" }
  ? "image-url"
  : TDef extends { readonly type: infer TKind extends string }
    ? TKind
    : "accessor" extends keyof TDef
      ? "value"
      : "formula" extends keyof TDef
        ? "formula"
        : "value";

type CellValueLabel = "a cell value (string, number, boolean, Date, null or undefined)";

type CheckedAccessor<
  T extends object,
  TAccessor,
  TContext,
  TValue,
  TLabel extends string,
> = ValidateAccessor<T, TAccessor, TContext, TValue, TLabel>;

/** What a plain column's accessor must return: anything when a transform converts it. */
type ValueAccessorValue<TDef, TCell> = "transform" extends keyof TDef ? unknown : TCell;

type ColumnKindLabel<TKind> = TKind extends "value"
  ? ""
  : TKind extends "image-url"
    ? "URL image "
    : TKind extends "image"
      ? "embedded image "
      : `${TKind & string} `;

/** Column kinds a `type` can name. `image-url` is `type: "image"` with `source: "url"`. */
type TypedColumnKind<TInputs> = Exclude<keyof TInputs, "value" | "formula" | "image-url">;

/**
 * Key-level check of a column definition, in the style of arktype: every key must be an option of
 * the column kind, and an unknown one is reported on that key with the options that exist.
 * Values are typed by the input union the definition is also checked against.
 */
type ValidateColumnKeys<TDef, TKeys, TOptions, TAccessorChecks> = {
  [K in keyof TDef]: K extends "type"
    ? // `undefined`: TypeScript adds `type?: undefined` to the untyped members of a union of
      // definitions, such as `flag ? { type: "checkbox", … } : { accessor: … }`.
      TDef[K] extends TypedColumnKind<TKeys> | undefined
      ? TDef[K]
      : TypedColumnKind<TKeys>
    : ColumnKindOf<TDef> extends keyof TKeys
      ? K extends TKeys[ColumnKindOf<TDef>]
        ? K extends "accessor"
          ? // The kind's accessor check, here rather than in the input shapes: it runs once,
            // and the error lands on `accessor` even when TypeScript can't tell which shape
            // to explain it with (a definition without `type`).
            TAccessorChecks[ColumnKindOf<TDef> & keyof TAccessorChecks]
          : K extends "style" | "headerStyle" | "dataBar" | "colorScale"
            ? CheckColors<TDef[K]>
            : K extends "iconSet"
              ? CheckIconSetSteps<TDef[K]>
              : unknown
        : ErrorMessage<`'${K & string}' is not an option of ${ColumnKindLabel<ColumnKindOf<TDef>>}columns. Options: ${JoinUnion<TOptions[ColumnKindOf<TDef> & keyof TOptions]>}`>
      : unknown;
};

/**
 * Input shape of each column kind. The accessor type parameter of the shapes is `any`: they take
 * `accessor` from `AccessorInputOf` and type `transform` from `TAccessor` themselves, and checking
 * a function accessor against `Accessor<T, …>` here compared its parameter with the whole row
 * type, once per kind and per column, which made type checking grow faster than the schema. The value and formula shapes leave out the keys they don't take
 * instead of typing them `never`: they are always in the union, and a `never` would replace the key
 * check's message with "not assignable to never". The formula shape keeps `accessor?: never`:
 * TypeScript relies on it to explain a value column's error against the value shape. A definition
 * with both is a value column (see `ColumnKindOf`), so its `formula` key gets the message.
 */
type ReportColumnInputs<
  T extends object,
  TId extends string,
  TColumnId extends string,
  TGroupId extends string,
  TDynamicId extends string,
  TBooleanColumnId extends TColumnId,
  TContext extends SchemaContext,
  _TDef,
  TAccessor,
  TTransformed,
  TDefault,
  TResult,
  TTables = NoFormulaTables,
> = {
  // Value and formula shapes are built from `ColumnDefinition` in one `Omit`: every column builds
  // them, and an `Omit` of an `Omit` doubled the mapped types created per column.
  value: Omit<
    ColumnDefinition<
      T,
      TContext,
      any,
      TColumnId,
      TGroupId,
      TDynamicId,
      FormulaLikeReference<TId, TColumnId>,
      TTables
    >,
    ValueColumnOmittedKeys
  > & {
    type?: never;
    accessor: AccessorInputOf<T, TAccessor, TContext>;
    transform?: (
      context: BoundRowTransformContext<T, AccessorValue<T, TAccessor>, TContext>,
    ) => TTransformed;
    defaultValue?: TDefault;
  };
  formula: Omit<
    ColumnDefinition<
      T,
      TContext,
      never,
      TColumnId,
      TGroupId,
      TDynamicId,
      FormulaLikeReference<TId, TColumnId>,
      TTables
    >,
    FormulaColumnOmittedKeys
  > & {
    type?: never;
    accessor?: never;
    formula: (
      context: FormulaFnArgs<
        TColumnId,
        TGroupId,
        TDynamicId,
        TContext,
        TBooleanColumnId,
        FormulaRowContext<TColumnId, TGroupId | TDynamicId>,
        TTables
      >,
    ) => TResult;
  };
  sparkline: Omit<
    SparklineRendererColumnInput<T, TColumnId, TGroupId, TDynamicId, TContext>,
    "accessor" | "transform" | "formula" | "dataBar" | "colorScale" | "iconSet" | "errorIndicator"
  >;
  badge: Omit<
    AccessorColumnInput<
      T,
      any,
      FormulaLikeReference<TId, TColumnId>,
      TColumnId,
      TGroupId,
      TDynamicId,
      TContext,
      CellValue,
      CellValue,
      AccessorInputOf<T, TAccessor, TContext>
    >,
    "formula" | "transform" | "dataBar" | "colorScale" | "iconSet"
  > &
    BadgeColumnDefinition<AccessorValue<T, TAccessor>, T, TContext> & { type: "badge" };
  checkbox: Omit<
    CheckboxRendererColumnInput<
      T,
      any,
      FormulaLikeReference<TId, TColumnId>,
      TColumnId,
      TGroupId,
      TDynamicId,
      TContext,
      AccessorInputOf<T, TAccessor, TContext>
    >,
    | "formula"
    | "format"
    | "summary"
    | "transform"
    | "dataBar"
    | "colorScale"
    | "iconSet"
    | "errorIndicator"
  >;
  // Embedded and URL images are two kinds, so the key check knows a URL image takes no
  // \`padding\` or \`mediaType\`.
  image: Exclude<
    OmitEach<
      ImageColumnInput<
        T,
        any,
        FormulaLikeReference<TId, TColumnId>,
        TColumnId,
        TGroupId,
        TDynamicId,
        TContext,
        AccessorInputOf<T, TAccessor, TContext>,
        AccessorInputOf<T, TAccessor, TContext>
      >,
      ImageColumnRejectedKeys
    >,
    { source: "url" }
  >;
  "image-url": Extract<
    OmitEach<
      ImageColumnInput<
        T,
        any,
        FormulaLikeReference<TId, TColumnId>,
        TColumnId,
        TGroupId,
        TDynamicId,
        TContext,
        AccessorInputOf<T, TAccessor, TContext>,
        AccessorInputOf<T, TAccessor, TContext>
      >,
      ImageColumnRejectedKeys | "mediaType" | "padding"
    >,
    { source: "url" }
  >;
  hyperlink: Omit<
    HyperlinkRendererColumnInput<
      T,
      any,
      FormulaLikeReference<TId, TColumnId>,
      TColumnId,
      TGroupId,
      TDynamicId,
      TContext,
      AccessorInputOf<T, TAccessor, TContext>
    >,
    "transform" | "formula" | "hyperlink" | "dataBar" | "colorScale" | "iconSet"
  > & {
    // Typed from `TAccessor` itself, like the value shape's `transform`.
    transform?: (
      context: BoundRowTransformContext<T, AccessorValue<T, TAccessor>, TContext>,
    ) => TTransformed;
  };
};

/**
 * The input shapes a definition is checked against: every column kind, as a plain union. No shape
 * is picked by a condition on the definition: callbacks are typed before the definition is known,
 * and a condition would freeze their parameters (`value: never`). The `type` key tells the shapes
 * apart. The kinds whose callbacks read `value` (`hyperlink`, `badge`) are always in the union.
 */
type ColumnInputFor<TDef, TInputs> =
  | TInputs[("value" | "formula" | "hyperlink" | "badge") & keyof TInputs]
  | (TDef extends { readonly type: unknown }
      ? ColumnKindOf<TDef> extends "hyperlink" | "badge"
        ? never
        : ColumnKindOf<TDef> extends keyof TInputs
          ? TInputs[ColumnKindOf<TDef>]
          : TInputs[keyof TInputs]
      : never);

/** Omit for each member of a union (plain `Omit` merges the members). */
type OmitEach<TInput, TKeys extends PropertyKey> = TInput extends unknown
  ? Omit<TInput, TKeys>
  : never;

type ValueColumnOmittedKeys =
  | "id"
  | "accessor"
  | "image"
  | "sparkline"
  | "type"
  | "transform"
  | "defaultValue"
  | "formula";
type FormulaColumnOmittedKeys =
  | "errorIndicator"
  | "id"
  | "accessor"
  | "image"
  | "sparkline"
  | "transform"
  | "type"
  | "formula";

/**
 * Keys an image column doesn't take. URL images also leave out `mediaType` and `padding`; the key
 * check reports them, as it treats embedded and URL images as two kinds.
 */
type ImageColumnRejectedKeys =
  | "colorScale"
  | "errorIndicator"
  | "conditionalStyle"
  | "dataBar"
  | "iconSet"
  | "defaultValue"
  | "expansion"
  | "formula"
  | "format"
  | "hyperlink"
  | "sparkline"
  | "summary"
  | "totalsRow"
  | "transform"
  | "validation";

type PrimitiveCellValueLabel =
  "a single cell value (string, number, boolean, Date, null or undefined)";

/** Input shape of each Excel table column kind. See `ReportColumnInputs`. */
type ExcelTableColumnInputs<
  T extends object,
  TId extends string,
  TColumnId extends string,
  TGroupId extends string,
  TDynamicId extends string,
  TBooleanColumnId extends TColumnId,
  TContext extends SchemaContext,
  _TDef,
  TAccessor,
  TTransformed,
  TDefault,
  TResult,
  TTables = NoFormulaTables,
> = {
  value: Omit<
    ColumnDefinition<
      T,
      TContext,
      any,
      TColumnId,
      TGroupId,
      TDynamicId,
      FormulaLikeReference<TId, TColumnId>,
      TTables
    >,
    ValueColumnOmittedKeys | "summary"
  > & {
    type?: never;
    accessor: AccessorInputOf<T, TAccessor, TContext>;
    transform?: (
      context: RowTransformContext<T, AccessorValue<T, TAccessor>, TContext>,
    ) => TTransformed;
    defaultValue?: TDefault;
  };
  formula: Omit<
    ColumnDefinition<
      T,
      TContext,
      never,
      TColumnId,
      TGroupId,
      TDynamicId,
      FormulaLikeReference<TId, TColumnId>,
      TTables
    >,
    FormulaColumnOmittedKeys | "defaultValue" | "summary"
  > & {
    type?: never;
    accessor?: never;
    formula: (
      context: FormulaFnArgs<
        TColumnId,
        TGroupId,
        TDynamicId,
        TContext,
        TBooleanColumnId,
        FormulaScalarRowContext<TColumnId, TGroupId | TDynamicId>,
        TTables
      >,
    ) => TResult;
  };
  sparkline: Omit<
    ExcelTableSparklineRendererColumnInput<T, TColumnId, TGroupId, TDynamicId, TContext>,
    | "accessor"
    | "defaultValue"
    | "formula"
    | "summary"
    | "transform"
    | "dataBar"
    | "colorScale"
    | "iconSet"
    | "errorIndicator"
  >;
  badge: Omit<
    ExcelTableAccessorColumnInput<
      T,
      any,
      FormulaLikeReference<TId, TColumnId>,
      TColumnId,
      TGroupId,
      TDynamicId,
      TContext,
      PrimitiveCellValue,
      PrimitiveCellValue,
      AccessorInputOf<T, TAccessor, TContext>
    >,
    "formula" | "summary" | "transform" | "dataBar" | "colorScale" | "iconSet"
  > &
    BadgeColumnDefinition<AccessorValue<T, TAccessor>, T, TContext> & { type: "badge" };
  checkbox: Omit<
    ExcelTableCheckboxRendererColumnInput<
      T,
      any,
      FormulaLikeReference<TId, TColumnId>,
      TColumnId,
      TGroupId,
      TDynamicId,
      TContext,
      AccessorInputOf<T, TAccessor, TContext>
    >,
    | "formula"
    | "format"
    | "summary"
    | "transform"
    | "dataBar"
    | "colorScale"
    | "iconSet"
    | "errorIndicator"
  >;
  // Embedded and URL images are two kinds, so the key check knows a URL image takes no
  // \`padding\` or \`mediaType\`.
  image: Exclude<
    OmitEach<
      ExcelTableImageColumnInput<
        T,
        any,
        FormulaLikeReference<TId, TColumnId>,
        TColumnId,
        TGroupId,
        TDynamicId,
        TContext,
        AccessorInputOf<T, TAccessor, TContext>,
        AccessorInputOf<T, TAccessor, TContext>
      >,
      ImageColumnRejectedKeys
    >,
    { source: "url" }
  >;
  "image-url": Extract<
    OmitEach<
      ExcelTableImageColumnInput<
        T,
        any,
        FormulaLikeReference<TId, TColumnId>,
        TColumnId,
        TGroupId,
        TDynamicId,
        TContext,
        AccessorInputOf<T, TAccessor, TContext>,
        AccessorInputOf<T, TAccessor, TContext>
      >,
      ImageColumnRejectedKeys | "mediaType" | "padding"
    >,
    { source: "url" }
  >;
  hyperlink: Omit<
    ExcelTableHyperlinkRendererColumnInput<
      T,
      any,
      FormulaLikeReference<TId, TColumnId>,
      TColumnId,
      TGroupId,
      TDynamicId,
      TContext,
      AccessorInputOf<T, TAccessor, TContext>
    >,
    "transform" | "formula" | "hyperlink" | "summary" | "dataBar" | "colorScale" | "iconSet"
  > & {
    transform?: (
      context: RowTransformContext<T, AccessorValue<T, TAccessor>, TContext>,
    ) => TTransformed;
  };
};

/**
 * The accessor as the input shapes take it; the key check validates it. While it is still being
 * inferred it is `never` (its default), and the shape offers any field or row function instead,
 * so an arrow function gets its `row` type. That branch doesn't depend on the accessor, so it is
 * computed once per row type.
 */
type AccessorInputOf<T extends object, TAccessor, TContext> = [TAccessor] extends [never]
  ? // Any string rather than every field: the key check validates the field and offers the
    // names, and a union of every field here cost a pass over the row type per column.
    (string & {}) | ((row: T, ctx: TContext) => unknown)
  : // Any string too: the key check reports a wrong field, and a literal here would combine with
    // its message into `never`, which collapses the whole definition.
    TAccessor | (string & {});

/**
 * The accessor check of each column kind. It runs once per column, in the key check: run inside
 * every input shape, it ran once per kind, each time over every field of the row.
 */
type ReportAccessorChecks<T extends object, TAccessor, TContext, TDef> = {
  value: CheckedAccessor<
    T,
    TAccessor,
    TContext,
    ValueAccessorValue<TDef, CellValue>,
    CellValueLabel
  >;
  badge: CheckedAccessor<
    T,
    TAccessor,
    TContext,
    BadgeSourceValue,
    "a cell value or a list of them"
  >;
  checkbox: CheckedAccessor<T, TAccessor, TContext, CheckboxSourceValue, "a boolean">;
  image: CheckedAccessor<T, TAccessor, TContext, ImageSourceValue, "image bytes">;
  "image-url": CheckedAccessor<T, TAccessor, TContext, ImageUrlSourceValue, "an image URL">;
  hyperlink: CheckedAccessor<
    T,
    TAccessor,
    TContext,
    ValueAccessorValue<TDef, CellValue>,
    CellValueLabel
  >;
};

type ExcelTableAccessorChecks<T extends object, TAccessor, TContext, TDef> = {
  value: CheckedAccessor<
    T,
    TAccessor,
    TContext,
    ValueAccessorValue<TDef, PrimitiveCellValue>,
    PrimitiveCellValueLabel
  >;
  badge: CheckedAccessor<T, TAccessor, TContext, PrimitiveCellValue, PrimitiveCellValueLabel>;
  checkbox: CheckedAccessor<T, TAccessor, TContext, CheckboxSourceValue, "a boolean">;
  image: CheckedAccessor<T, TAccessor, TContext, ImageSourceValue, "image bytes">;
  "image-url": CheckedAccessor<T, TAccessor, TContext, ImageUrlSourceValue, "an image URL">;
  hyperlink: CheckedAccessor<
    T,
    TAccessor,
    TContext,
    ValueAccessorValue<TDef, PrimitiveCellValue>,
    PrimitiveCellValueLabel
  >;
};

/** Keys each column kind takes. */
type ColumnKeysOf<TInputs> = { [K in keyof TInputs]: AllowedKeys<TInputs[K]> };

/** Keys each column kind lists as options in messages. */
type ColumnOptionsOf<TInputs> = {
  [K in keyof TInputs]: Exclude<OptionKeys<TInputs[K]>, "kind" | "type">;
};

/**
 * Keys of each kind, from the input shapes with generic ids. They don't depend on the columns
 * declared so far, so TypeScript computes them once per row type instead of once per column.
 */
type ReportColumnKeys<T extends object, TContext extends SchemaContext> = ColumnKeysOf<
  ReportColumnInputs<
    T,
    string,
    string,
    string,
    string,
    never,
    TContext,
    {},
    unknown,
    unknown,
    unknown,
    unknown
  >
>;
type ReportColumnOptions<T extends object, TContext extends SchemaContext> = ColumnOptionsOf<
  ReportColumnInputs<
    T,
    string,
    string,
    string,
    string,
    never,
    TContext,
    {},
    unknown,
    unknown,
    unknown,
    unknown
  >
>;
type ExcelTableColumnKeys<T extends object, TContext extends SchemaContext> = ColumnKeysOf<
  ExcelTableColumnInputs<
    T,
    string,
    string,
    string,
    string,
    never,
    TContext,
    {},
    unknown,
    unknown,
    unknown,
    unknown
  >
>;
type ExcelTableColumnOptions<T extends object, TContext extends SchemaContext> = ColumnOptionsOf<
  ExcelTableColumnInputs<
    T,
    string,
    string,
    string,
    string,
    never,
    TContext,
    {},
    unknown,
    unknown,
    unknown,
    unknown
  >
>;

/**
 * The cell value `NumericVisualCheck` checks, read from the definition alone: a path accessor's
 * field, a function accessor's return, or a formula's result. Naming `column()`'s own `TAccessor`
 * or `TTransformed` in the check fixes them while `transform`'s parameter is typed, so the
 * transform's return was inferred as `never`. A column with a `transform` is checked when it is
 * planned instead (`assertNumericVisualValue`).
 */
type CheckedCellValue<T extends object, TDef> = TDef extends { transform: unknown }
  ? never
  : TDef extends { formula: (...args: any[]) => infer R }
    ? FormulaColumnValue<R>
    : TDef extends { accessor: infer A extends string }
      ? ColumnValueOfKind<T, ColumnKindOf<TDef>, A, never, never, never>
      : TDef extends { accessor: infer A extends (...args: any[]) => unknown }
        ? ColumnValueOfKind<T, ColumnKindOf<TDef>, A, never, never, never>
        : never;

/** What a non-numeric cell value is, in words, for `NumericVisualCheck`'s message. */
type NonNumericKind<TValue> = [TValue] extends [string]
  ? "text"
  : [TValue] extends [Date]
    ? "dates"
    : [TValue] extends [boolean]
      ? "booleans"
      : "values that are not numbers";

/**
 * `dataBar` and `colorScale` shade a cell by its number, so they are only offered on columns whose
 * cells hold numbers (`null` and `undefined` allowed). The error sits on the key at fault.
 */
type NumericVisualCheck<TDef, TValue> = TDef extends
  | { dataBar: unknown }
  | { colorScale: unknown }
  | { iconSet: unknown }
  ? [Exclude<TValue, null | undefined>] extends [never]
    ? unknown
    : [Exclude<TValue, null | undefined>] extends [number]
      ? unknown
      : {
          [
            K in keyof TDef & ("dataBar" | "colorScale" | "iconSet")
          ]: ErrorMessage<`'${K & string}' needs a numeric column, and this column's cells hold ${NonNumericKind<Exclude<TValue, null | undefined>>}. Use it on a number column, or convert the value in the accessor or transform`>;
        }
  : unknown;

/** Icons in a set, read from its name (`"3-arrows"` has 3). */
type IconCount<TIcons> = TIcons extends `${infer TCount extends 3 | 4 | 5}-${string}`
  ? TCount
  : never;
type StepCount<TCount> = TCount extends 3 ? 2 : TCount extends 4 ? 3 : TCount extends 5 ? 4 : never;

/**
 * Checks an `iconSet` on its keys: a set Excel has, `steps` with one entry fewer than the set has
 * icons (reported on `icons`), and steps for `unit: "number"`.
 */
type CheckIconSetSteps<TIconSet> = TIconSet extends { readonly icons: infer TIcons extends string }
  ? string extends TIcons
    ? unknown
    : TIcons extends IconSetName
      ? TIconSet extends { readonly steps: infer TSteps extends readonly unknown[] }
        ? TSteps["length"] extends StepCount<IconCount<TIcons>>
          ? unknown
          : // On \`icons\`: a message on an array key would be reported once per step.
            {
              icons: ErrorMessage<`'${TIcons}' has ${IconCount<TIcons>} icons, so steps takes ${StepCount<IconCount<TIcons>>} values (where each icon after the first starts), not ${TSteps["length"]}`>;
            }
        : TIconSet extends { readonly unit: "number" }
          ? {
              unit: ErrorMessage<`unit "number" reads steps as cell values: give steps, or use "percent" or "percentile" for Excel's even split`>;
            }
          : unknown
      : {
          icons: ErrorMessage<`'${TIcons}' is not an Excel icon set. Sets: ${JoinUnion<IconSetName>}`>;
        }
  : unknown;

/**
 * `place` names a column, group or dynamic block declared before this column. An unknown id gets a
 * message on the key, listing the ids declared so far.
 */
type PlaceCheck<TDef, TIds extends string> = TDef extends { place: infer TPlace }
  ? TPlace extends { before: infer TTarget extends string }
    ? PlaceTargetCheck<TTarget, TIds, "before">
    : TPlace extends { after: infer TTarget extends string }
      ? PlaceTargetCheck<TTarget, TIds, "after">
      : unknown
  : unknown;

type PlaceTargetCheck<
  TTarget extends string,
  TIds extends string,
  TSide extends string,
> = string extends TTarget
  ? unknown
  : [TTarget] extends [TIds]
    ? unknown
    : {
        place: {
          [
            K in TSide
          ]: ErrorMessage<`'${TTarget}' is not a column, group or dynamic block declared before this column. Declared: ${JoinUnion<TIds>}`>;
        };
      };

/** Value a column writes into its cells, by column kind. */
type ColumnValueOf<
  T extends object,
  TDef,
  TAccessor,
  TTransformed,
  TDefault,
  TResult,
> = ColumnValueOfKind<T, ColumnKindOf<TDef>, TAccessor, TTransformed, TDefault, TResult>;

/** The kind is computed once by `ColumnValueOf`, not once per branch. */
type ColumnValueOfKind<
  T extends object,
  TKind,
  TAccessor,
  TTransformed,
  TDefault,
  TResult,
> = TKind extends "formula"
  ? FormulaColumnValue<TResult>
  : TKind extends "checkbox"
    ? boolean
    : TKind extends "sparkline"
      ? SparklineColumnValue
      : TKind extends "image" | "image-url"
        ? never
        : TKind extends "badge"
          ? ColumnCellValue<AccessorValue<T, TAccessor>>
          : AccessorColumnValue<AccessorValue<T, TAccessor>, TTransformed, TDefault>;

/**
 * The value type of a sparkline column: it holds no cell value, and the brand lets
 * `typed-xlsx/core`, which has no sparklines, refuse the schema when it is given to `.table()`.
 */
export interface SparklineColumnValue {
  readonly "~sparkline": true;
}

type BooleanColumnIdOf<TDef, TId extends string> =
  ColumnKindOf<TDef> extends "checkbox" ? TId : never;

export interface GroupDefinition<
  T extends object,
  TId extends string = string,
  TContext extends SchemaContext = SchemaContext,
> extends BaseSchemaNodeDefinition<T, TContext> {
  id: TId;
  kind: "group";
  children: SchemaNode<T, TContext>[];
  hidden?: boolean;
}

export interface DynamicDefinition<
  T extends object,
  TId extends string = string,
  TContext extends SchemaContext = SchemaContext,
> extends BaseSchemaNodeDefinition<T, TContext> {
  id: TId;
  kind: "dynamic";
  build: (builder: unknown, args: { ctx: TContext }) => void;
}

export type SchemaNode<T extends object, TContext extends SchemaContext = SchemaContext> =
  | ColumnDefinition<T, TContext, any, any, any, any, any>
  | GroupDefinition<T, string, TContext>
  | DynamicDefinition<T, string, TContext>;

export interface SchemaDefinition<
  T extends object,
  TColumnId extends string = string,
  TGroupId extends string = never,
  TDynamicId extends string = never,
  TSchemaContext extends SchemaContext = SchemaContext,
  TKind extends SchemaKind = "report",
  TColumnValues = { [K in TColumnId]: unknown },
  TTables = NoFormulaTables,
> {
  kind: TKind;
  columns: SchemaNode<T, TSchemaContext>[];
  // `| undefined` on optional fields: the builders set them to undefined, which projects with
  // exactOptionalPropertyTypes would otherwise reject inside the shipped declarations.
  theme?: SpreadsheetTheme | undefined;
  /** Whole-row style and conditional rules, from `.rows()`. */
  rows?: ResolvedSchemaRows<T, TSchemaContext> | undefined;
  /** Names of the tables the schema reads, declared with `.uses()`. */
  uses?: readonly string[] | undefined;
  readonly __columnIds?: TColumnId | undefined;
  readonly __columnValues?: TColumnValues | undefined;
  readonly __groupIds?: TGroupId | undefined;
  readonly __dynamicIds?: TDynamicId | undefined;
  // No `| undefined`: the table API reads the context type through `Required<…>["__context"]`.
  readonly __context?: TSchemaContext;
  readonly __kind?: TKind | undefined;
  /**
   * The tables the schema reads with `.uses()`, each with its column value types. A parameter, so
   * a schema that reads tables is not assignable to one typed as reading none: `.table()` then
   * always asks for `tables`. Written as a function parameter so the check goes that way only.
   */
  readonly "~tables"?: ((tables: TTables) => void) | undefined;
  /**
   * The same check without `strictFunctionTypes`, which makes function parameters bivariant: the
   * names of the tables read. `"rates"[]` is not assignable to `never[]`, and `any` tables still
   * accept every schema.
   */
  readonly "~reads"?: readonly (keyof TTables)[] | undefined;
}

export type ReportSchemaDefinition<
  T extends object,
  TColumnId extends string = string,
  TGroupId extends string = never,
  TDynamicId extends string = never,
  TSchemaContext extends SchemaContext = SchemaContext,
  TColumnValues = { [K in TColumnId]: unknown },
  TTables = NoFormulaTables,
> = SchemaDefinition<
  T,
  TColumnId,
  TGroupId,
  TDynamicId,
  TSchemaContext,
  "report",
  TColumnValues,
  TTables
>;

export type ExcelTableSchemaDefinition<
  T extends object,
  TColumnId extends string = string,
  TGroupId extends string = never,
  TDynamicId extends string = never,
  TSchemaContext extends SchemaContext = SchemaContext,
  TColumnValues = { [K in TColumnId]: unknown },
  TTables = NoFormulaTables,
> = SchemaDefinition<
  T,
  TColumnId,
  TGroupId,
  TDynamicId,
  TSchemaContext,
  "excel-table",
  TColumnValues,
  TTables
>;

export type SchemaColumnId<TSchema> =
  TSchema extends SchemaDefinition<any, infer TColumnId, any, any, any, any, any, any>
    ? TColumnId
    : never;
export type SchemaGroupId<TSchema> =
  TSchema extends SchemaDefinition<any, any, infer TGroupId, any, any, any, any, any>
    ? TGroupId
    : never;
export type SchemaDynamicId<TSchema> =
  TSchema extends SchemaDefinition<any, any, any, infer TDynamicId, any, any, any, any>
    ? TDynamicId
    : never;
export type SchemaContextOf<TSchema> =
  TSchema extends SchemaDefinition<any, any, any, any, infer TSchemaContext, any, any, any>
    ? TSchemaContext
    : never;
export type SchemaGroupContext<TSchema> = SchemaContextOf<TSchema>;
/** Value type of each column, as written into its cells. */
export type SchemaColumnValues<TSchema> =
  TSchema extends SchemaDefinition<any, any, any, any, any, any, infer TColumnValues, any>
    ? { [K in keyof TColumnValues]: TColumnValues[K] }
    : never;
/** One table of `.uses()`: its schema, or `{ schema, select }` to read only some of its columns. */
export type SchemaUsesInput =
  | SchemaDefinition<any, any, any, any, any, any, any, any>
  | {
      schema: SchemaDefinition<any, any, any, any, any, any, any, any>;
      select?: { include?: readonly string[]; exclude?: readonly string[] };
    };

type SchemaUsesColumns<TInput> = TInput extends {
  schema: infer TSchema;
  select?: infer TSelection;
}
  ? ChartTableShapeOf<TSchema, TSelection>["columns"]
  : ChartTableShapeOf<TInput, undefined>["columns"];

/** `.uses()` input as the tables a schema reads: each name with its column value types. */
export type SchemaUsesShape<TUses> = { [TName in keyof TUses]: SchemaUsesColumns<TUses[TName]> };

/**
 * The tables a schema reads (`.uses()`), each with its column value types: `{}` when it reads none.
 * When the schema's tables are typed `any`, as in a helper that takes any schema, it is `any`.
 */
export type SchemaTablesOf<TSchema> = TSchema extends {
  readonly "~tables"?: ((tables: infer TTables) => void) | undefined;
}
  ? unknown extends TTables
    ? 0 extends 1 & TTables
      ? any
      : NoFormulaTables
    : TTables
  : NoFormulaTables;

/**
 * The schema a builder builds: the plain `ReportSchemaDefinition` or `ExcelTableSchemaDefinition`,
 * with the tables it reads as its last type parameter when it reads any.
 */
type BuiltSchema<
  TKind extends SchemaKind,
  T extends object,
  TColumnId extends string,
  TGroupId extends string,
  TDynamicId extends string,
  TSchemaContext extends SchemaContext,
  TColumnValues,
> = [keyof TablesOfValues<TColumnValues>] extends [never]
  ? TKind extends "excel-table"
    ? ExcelTableSchemaDefinition<T, TColumnId, TGroupId, TDynamicId, TSchemaContext, TColumnValues>
    : ReportSchemaDefinition<T, TColumnId, TGroupId, TDynamicId, TSchemaContext, TColumnValues>
  : TKind extends "excel-table"
    ? ExcelTableSchemaDefinition<
        T,
        TColumnId,
        TGroupId,
        TDynamicId,
        TSchemaContext,
        TColumnValues,
        TablesOfValues<TColumnValues>
      >
    : ReportSchemaDefinition<
        T,
        TColumnId,
        TGroupId,
        TDynamicId,
        TSchemaContext,
        TColumnValues,
        TablesOfValues<TColumnValues>
      >;

export type SchemaKindOf<TSchema> =
  TSchema extends SchemaDefinition<any, any, any, any, any, infer TKind, any, any> ? TKind : never;

interface GroupOptions<TContext extends SchemaContext> {
  header?: LazyText<SchemaTextContext<TContext>>;
  condition?: StructureConditionDefinition<TContext>;
  /** Hides every column of the group in Excel; see the column option `hidden`. */
  hidden?: boolean;
}

interface DynamicOptions<TContext extends SchemaContext> {
  condition?: StructureConditionDefinition<TContext>;
}

interface BuiltSchemaNodeOwner<T extends object, TContext extends SchemaContext> {
  build(): { columns: SchemaNode<T, TContext>[] };
}

const DEFAULT_BADGE_STYLE: CellStyle = {
  fill: { color: { rgb: "E2E8F0" } },
  font: { bold: true, color: { rgb: "334155" } },
  alignment: { horizontal: "center", vertical: "center" },
};

const DEFAULT_CHECKBOX_STYLE: CellStyle = {
  alignment: { horizontal: "center", vertical: "center" },
  font: { bold: true, color: { rgb: "0F172A" } },
};

function normalizeColumnDefinition<T extends object, TContext extends SchemaContext>(
  id: string,
  definition: ColumnDefinition<T, TContext, any, any, any, any, any>,
) {
  assertFormulaHyperlinkHasNoTooltip(id, definition);
  const normalizedDefinition = normalizeRendererColumnDefinition(definition) as ColumnDefinition<
    T,
    TContext,
    any,
    any,
    any,
    any,
    any
  >;
  const { sparkline, ...definitionWithoutSparkline } = normalizedDefinition;
  assertVisualFormatOptions(id, normalizedDefinition);
  assertColumnWidths(id, normalizedDefinition);

  return {
    kind: "column" as const,
    ...definitionWithoutSparkline,
    id,
    ...(normalizedDefinition.summary
      ? { summary: normalizeSummaryInput<T, TContext>(normalizedDefinition.summary) }
      : {}),
    ...(normalizedDefinition.conditionalStyle
      ? {
          conditionalStyle: normalizeConditionalStyleInput(
            normalizedDefinition.conditionalStyle,
          ) as ConditionalStyleRule<string, string>[],
        }
      : {}),
    ...(normalizedDefinition.type === "sparkline" && sparkline ? { sparkline } : {}),
  } as ColumnDefinition<T, TContext, any, any, any, any, any>;
}

/** A `HYPERLINK()` formula cannot carry a tooltip, so asking for both is an error at build time. */
function assertFormulaHyperlinkHasNoTooltip(id: string, definition: object) {
  const column = definition as {
    type?: string;
    as?: HyperlinkMode;
    tooltip?: unknown;
    target?: unknown;
    hyperlink?: unknown;
  };
  const link = (column.type === "hyperlink" ? column.target : column.hyperlink) as
    | { as?: HyperlinkMode; tooltip?: unknown }
    | undefined;
  const staticLink = link && typeof link === "object" ? link : undefined;
  const as = staticLink?.as ?? (column.type === "hyperlink" ? column.as : undefined);
  const tooltip = staticLink?.tooltip ?? (column.type === "hyperlink" ? column.tooltip : undefined);
  if (as === "formula" && tooltip !== undefined) {
    throw new Error(
      `Column '${id}' has a hyperlink with as: "formula" and a tooltip. A HYPERLINK() formula cannot show a tooltip: remove the tooltip or use as: "auto" or "link".`,
    );
  }
}

function normalizeRendererColumnDefinition<T extends object, TContext extends SchemaContext>(
  definition: ColumnDefinition<T, TContext, any, any, any, any, any>,
) {
  if (definition.type === "sparkline") {
    const {
      emptyCells,
      sparklineType,
      source,
      type,
      show,
      colors,
      style,
      lineWeight,
      minAxisType,
      maxAxisType,
      manualMin,
      manualMax,
      rightToLeft,
      ...rest
    } = definition as ColumnDefinition<T, TContext, any, any, any, any, any> &
      Omit<SparklineDefinition<string, string, string>, "type"> & {
        sparklineType?: SparklineType;
      };

    return {
      ...rest,
      type,
      sparkline: normalizeSparklineInput({
        source,
        type: sparklineType,
        emptyCells,
        show,
        colors,
        style,
        lineWeight,
        minAxisType,
        maxAxisType,
        manualMin,
        manualMax,
        rightToLeft,
      } as SparklineInput<string, string, string>) as ResolvedSparklineDefinition,
    };
  }

  if (definition.type === "badge") {
    const { defaultVariant, style, variants, ...rest } = definition as ColumnDefinition<
      T,
      TContext,
      any,
      any,
      any,
      any,
      any
    > &
      BadgeColumnDefinition<BadgeSourceValue, T, TContext>;

    return {
      ...rest,
      style: normalizeBadgeStyle(rest.accessor, style, variants, defaultVariant),
      transform: normalizeBadgeTransform(variants, defaultVariant),
    };
  }

  if (definition.type === "checkbox") {
    const { style, ...rest } = definition as ColumnDefinition<
      T,
      TContext,
      any,
      any,
      any,
      any,
      any
    > &
      CheckboxColumnDefinition;

    return {
      ...rest,
      width: rest.width ?? 8,
      style: normalizeCheckboxStyle(style),
      transform: normalizeCheckboxTransform(),
    };
  }

  if (definition.type === "image") {
    const { alt, fit, mediaType, padding, size, source, ...rest } = definition as ColumnDefinition<
      T,
      TContext,
      any,
      any,
      any,
      any,
      any
    > & {
      alt?: ImageAltInput<T, TContext>;
      fit?: ImageFit;
      mediaType?: ImageMediaTypeInput<T, TContext>;
      padding?: number | ImagePadding;
      size?: ImageSize;
      source?: ImageColumnSource;
    };

    return {
      ...rest,
      image: {
        alt,
        fit,
        mediaType,
        padding,
        size,
        source,
      },
    };
  }

  if (definition.type === "hyperlink") {
    const { as, linkStyle, target, tooltip, ...rest } = definition as ColumnDefinition<
      T,
      TContext,
      any,
      any,
      any,
      any,
      any
    > & {
      as?: HyperlinkMode;
      linkStyle?: CellStyle;
      target: HyperlinkInput<T, TContext>;
      tooltip?: LazyText<BoundRowHyperlinkContext<T, TContext>>;
    };

    return {
      ...rest,
      hyperlink: normalizeHyperlinkRendererTarget(target, tooltip, linkStyle, as),
    };
  }

  return definition;
}

function normalizeBadgeTransform<T extends object, TContext extends SchemaContext>(
  variants?: Partial<Record<string, BadgeVariantDefinition<T, any, TContext>>>,
  defaultVariant?: BadgeVariantDefinition<T, any, TContext>,
): TransformFn<T, unknown, TContext> {
  return (context) => {
    return mapRendererValue(context.value, (value) => {
      const variant = resolveBadgeVariant(value, variants, defaultVariant);
      const label = resolveBadgeVariantLabel(variant, context, value);

      return label ?? toBadgeCellValue(value);
    });
  };
}

function normalizeBadgeStyle<T extends object, TContext extends SchemaContext>(
  accessor: Accessor<T, unknown, TContext> | Path<T> | undefined,
  style: CellStyle | StyleFn<T, TContext> | undefined,
  variants?: Partial<Record<string, BadgeVariantDefinition<T, any, TContext>>>,
  defaultVariant?: BadgeVariantDefinition<T, any, TContext>,
): CellStyle | StyleFn<T, TContext> {
  // With a fixed column style, each variant always merges to the same style: build it once.
  const styleByVariant = new Map<BadgeVariantDefinition<T, any, TContext> | undefined, CellStyle>();

  return (context) => {
    const value = accessor
      ? resolveAccessor(context.row, accessor as Accessor<T, unknown, TContext>, context.ctx)
      : undefined;
    const variant = resolveBadgeVariant(value, variants, defaultVariant);
    if (typeof style !== "function") {
      let merged = styleByVariant.get(variant);
      if (!merged) {
        merged = reuseCellStyle(
          deepMerge<CellStyle>(DEFAULT_BADGE_STYLE, style, resolveBadgeVariantStyle(variant)),
        );
        styleByVariant.set(variant, merged);
      }
      return merged;
    }

    return deepMerge<CellStyle>(
      DEFAULT_BADGE_STYLE,
      resolveRendererStyle(style, context),
      resolveBadgeVariantStyle(variant),
    );
  };
}

function normalizeCheckboxTransform<
  T extends object,
  TContext extends SchemaContext,
>(): TransformFn<T, CheckboxSourceValue, TContext> {
  return ({ value }) => {
    return mapRendererValue(value, (item) => {
      if (item === null || item === undefined) {
        return null;
      }

      return item === true;
    });
  };
}

function normalizeCheckboxStyle<T extends object, TContext extends SchemaContext>(
  style: CellStyle | StyleFn<T, TContext> | undefined,
): CellStyle | StyleFn<T, TContext> {
  if (typeof style !== "function") {
    const merged = reuseCellStyle(
      withCellControl(deepMerge<CellStyle>(DEFAULT_CHECKBOX_STYLE, style), "checkbox"),
    );
    return () => merged;
  }

  return (context) =>
    withCellControl(
      deepMerge<CellStyle>(DEFAULT_CHECKBOX_STYLE, resolveRendererStyle(style, context)),
      "checkbox",
    );
}

function resolveRendererStyle<T extends object, TContext extends SchemaContext>(
  style: CellStyle | StyleFn<T, TContext> | undefined,
  context: BoundRowStyleContext<T, TContext>,
): CellStyle | undefined {
  if (typeof style !== "function") {
    return style;
  }

  if (style.length >= 3) {
    return (style as (row: T, rowIndex: number, subRowIndex: number) => CellStyle | undefined)(
      context.row,
      context.rowIndex,
      context.subRowIndex,
    );
  }

  return style(context);
}

function resolveBadgeVariant(
  value: unknown,
  variants?: Partial<Record<string, BadgeVariantDefinition<any, any, any>>>,
  defaultVariant?: BadgeVariantDefinition<any, any, any>,
) {
  const variant = variants?.[toBadgeKey(value)];
  return variant ?? defaultVariant;
}

function resolveBadgeVariantLabel<T extends object, TContext extends SchemaContext>(
  variant: BadgeVariantDefinition<T, any, TContext> | undefined,
  context: BoundRowTransformContext<T, unknown, TContext>,
  value: unknown,
) {
  if (!variant || !isBadgeVariantOptions(variant)) {
    return undefined;
  }

  const label = variant.label;
  if (typeof label !== "function") {
    return label;
  }

  return label({
    ...context,
    value,
  });
}

function resolveBadgeVariantStyle(variant?: BadgeVariantDefinition<any, any, any>) {
  if (!variant) {
    return undefined;
  }

  return isBadgeVariantOptions(variant) ? variant.style : variant;
}

function isBadgeVariantOptions(
  variant: BadgeVariantDefinition<any, any, any>,
): variant is BadgeVariantOptions<any, any, any> {
  return "label" in variant || "style" in variant;
}

function toBadgeCellValue(value: unknown): PrimitiveCellValue {
  if (
    value === null ||
    value === undefined ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean" ||
    value instanceof Date
  ) {
    return value;
  }

  return String(value);
}

function mapRendererValue(
  value: unknown,
  mapValue: (value: unknown) => PrimitiveCellValue,
): CellValue {
  return Array.isArray(value) ? value.map(mapValue) : mapValue(value);
}

function toBadgeKey(value: unknown) {
  if (value === null) {
    return "null";
  }

  if (value === undefined) {
    return "undefined";
  }

  return String(value);
}

function normalizeHyperlinkRendererTarget<T extends object, TContext extends SchemaContext>(
  target: HyperlinkInput<T, TContext>,
  tooltip?: LazyText<BoundRowHyperlinkContext<T, TContext>>,
  linkStyle?: CellStyle,
  as?: HyperlinkMode,
): HyperlinkInput<T, TContext> {
  if (!tooltip && !linkStyle && !as) {
    return target;
  }

  return (context) => {
    const resolved = typeof target === "function" ? target(context) : target;
    if (!resolved) {
      return resolved;
    }

    if (typeof resolved === "string") {
      return {
        target: resolved,
        tooltip,
        style: linkStyle,
        ...(as ? { as } : {}),
      };
    }

    const resolvedAs = resolved.as ?? as;
    return {
      ...resolved,
      tooltip: resolved.tooltip ?? tooltip,
      style: resolved.style ?? linkStyle,
      ...(resolvedAs ? { as: resolvedAs } : {}),
    };
  };
}

function normalizeGroupNode<T extends object, TContext extends SchemaContext>(
  id: string,
  options: GroupOptions<TContext> | undefined,
  childBuilder: BuiltSchemaNodeOwner<T, TContext>,
): GroupDefinition<T, string, TContext> {
  return {
    id,
    kind: "group",
    ...(options?.header ? { header: options.header } : {}),
    ...(options?.condition ? { condition: options.condition } : {}),
    ...(options?.hidden ? { hidden: true } : {}),
    children: [...childBuilder.build().columns] as SchemaNode<T, TContext>[],
  };
}

function normalizeDynamicNode<T extends object, TContext extends SchemaContext>(
  id: string,
  build: (builder: unknown, args: { ctx: TContext }) => void,
  options?: DynamicOptions<TContext>,
): DynamicDefinition<T, string, TContext> {
  return {
    id,
    kind: "dynamic",
    build,
    ...(options?.condition ? { condition: options.condition } : {}),
  };
}

abstract class BaseSchemaBuilder<
  T extends object,
  TColumnId extends string,
  TGroupId extends string,
  TDynamicId extends string,
  TSchemaContext extends SchemaContext,
  TBooleanColumnId extends TColumnId = never,
  TColumnValues = EmptyColumnValues,
> {
  /**
   * Type-only. Without a member that uses it, `infer` in `ChildBooleanColumnIds` falls back to
   * the constraint, and every column built inside a group was typed as a boolean in formulas.
   */
  declare readonly __booleanColumnIds?: TBooleanColumnId;
  protected readonly nodes: SchemaNode<T, TSchemaContext>[] = [];
  /**
   * Ids declared at this level: a column, group or dynamic block can't share one. Ids in different
   * groups may repeat, as long as a group `condition` or `select` keeps only one of them in a table:
   * columns actually written are checked when the table is written.
   */
  protected readonly ids = new Set<string>();
  /** Names of the tables declared with `.uses()`, in order. */
  protected readonly usedTables = new Set<string>();
  protected currentTheme?: SpreadsheetTheme;
  protected currentRows?: ResolvedSchemaRows<T, TSchemaContext>;

  protected abstract createChildBuilder(): this;
  protected abstract buildSchema(
    kind: SchemaKind,
  ): SchemaDefinition<T, TColumnId, TGroupId, TDynamicId, TSchemaContext, any, TColumnValues, any>;
  protected abstract readonly schemaKind: SchemaKind;

  protected ensureIdAvailable(id: string) {
    if (this.ids.has(id)) {
      throw new Error(`Column with id '${id}' already exists.`);
    }

    this.ids.add(id);
  }

  /** A placement names an id declared before the column at the same level. */
  protected assertPlacement(id: string, place: ColumnPlacement | undefined) {
    if (place === undefined) return;
    const target = place.before ?? place.after;
    const side = place.before !== undefined ? "before" : "after";
    if (typeof target !== "string" || (place.before !== undefined && place.after !== undefined)) {
      throw new Error(
        `Column '${id}': place takes either { before: id } or { after: id }, with the id of a column, group or dynamic block.`,
      );
    }
    if (!this.ids.has(target)) {
      throw new Error(
        `Column '${id}' is placed ${side} '${target}', which is not declared before it at the same level. A column can be placed next to a column, group or dynamic block declared earlier in the same group (or at the top level, for a top-level column).`,
      );
    }
  }

  protected addColumnNode(node: SchemaNode<T, TSchemaContext>) {
    this.nodes.push(node);
  }

  protected groupImpl<const TId extends string>(
    id: TId,
    optionsOrBuild: GroupOptions<TSchemaContext> | ((builder: this) => unknown),
    maybeBuild?: (builder: this) => unknown,
  ) {
    this.ensureIdAvailable(id);
    const build = typeof optionsOrBuild === "function" ? optionsOrBuild : maybeBuild;
    const options = typeof optionsOrBuild === "function" ? undefined : optionsOrBuild;
    if (!build) {
      throw new Error(`Group '${id}' requires a build callback.`);
    }

    const childBuilder = this.createChildBuilder();
    build(childBuilder);
    if (childBuilder.currentRows) {
      throw new Error(
        `rows() was called inside group '${id}'. Row styles cover the whole table: call rows() on the schema, after its columns.`,
      );
    }
    this.addColumnNode(normalizeGroupNode<T, TSchemaContext>(id, options, childBuilder));
  }

  protected dynamicImpl<const TId extends string>(
    id: TId,
    optionsOrBuild:
      | DynamicOptions<TSchemaContext>
      | ((builder: this, args: { ctx: TSchemaContext }) => void),
    maybeBuild?: (builder: this, args: { ctx: TSchemaContext }) => void,
  ) {
    this.ensureIdAvailable(id);
    const build = typeof optionsOrBuild === "function" ? optionsOrBuild : maybeBuild;
    const options = typeof optionsOrBuild === "function" ? undefined : optionsOrBuild;
    if (!build) {
      throw new Error(`Dynamic '${id}' requires a build callback.`);
    }

    this.addColumnNode(normalizeDynamicNode<T, TSchemaContext>(id, build as never, options));
  }

  /** Adds a column set's columns, groups and dynamic blocks, checking every id they declare. */
  protected columnsImpl(set: BaseSchemaBuilder<any, any, any, any, any, any, any>) {
    if (!(set instanceof BaseSchemaBuilder)) {
      throw new Error("columns() takes a column set made with defineColumns().");
    }

    if (set.schemaKind !== this.schemaKind) {
      throw new Error(
        `This column set was defined for ${set.schemaKind} schemas, not ${this.schemaKind} schemas: create it with defineColumns<Row>(${this.schemaKind === "excel-table" ? '{ mode: "excel-table" }' : ""}).`,
      );
    }

    if (set.currentRows) {
      throw new Error(
        "This column set calls rows(). Row styles belong to the schema that owns the rows: call rows() on the schema instead of the set.",
      );
    }

    for (const name of set.usedTables) this.usedTables.add(name);
    // The set's top-level nodes land at this level; ids nested in its groups follow the same
    // rule as any group's.
    for (const node of set.nodes as SchemaNode<T, TSchemaContext>[]) {
      this.ensureIdAvailable(node.id);
      this.addColumnNode(node);
    }
  }

  theme(theme: SpreadsheetTheme) {
    this.currentTheme = theme;
    return this;
  }

  /** `rows()`; public on each builder, so the base keeps column ids out of a parameter. */
  protected rowsImpl(definition: SchemaRowsDefinition<T, TSchemaContext, string, string>) {
    if (this.currentRows) {
      throw new Error(
        "rows() was already called on this schema. Put the style and the conditional rules in one rows() call.",
      );
    }
    const conditionalStyle = normalizeConditionalStyleInput(definition.conditionalStyle) as
      | ConditionalStyleRule<string, string>[]
      | undefined;
    this.currentRows = {
      ...(definition.style ? { style: definition.style } : {}),
      ...(conditionalStyle ? { conditionalStyle } : {}),
    };
  }

  protected usesImpl(tables: Record<string, unknown>) {
    if (typeof tables !== "object" || tables === null || Array.isArray(tables)) {
      throw new Error(".uses() takes an object of schemas, such as .uses({ rates: ratesSchema }).");
    }
    for (const [name, input] of Object.entries(tables)) {
      const schema =
        typeof input === "object" && input !== null && "schema" in input
          ? (input as { schema: unknown }).schema
          : input;
      if (
        typeof schema !== "object" ||
        schema === null ||
        !Array.isArray((schema as { columns?: unknown }).columns)
      ) {
        throw new Error(
          `.uses(): '${name}' must be a built schema (createExcelSchema<Row>()...build()), or { schema, select }.`,
        );
      }
      this.usedTables.add(name);
    }
  }

  /** The `uses` field of the built schema: only set when the schema reads other tables. */
  protected usesField() {
    return this.usedTables.size > 0 ? { uses: [...this.usedTables] } : {};
  }

  group<const TId extends string, TResult>(
    id: TId,
    build: (builder: this) => TResult,
  ): BaseSchemaBuilder<
    T,
    TColumnId | Exclude<ChildColumnIds<TResult>, TColumnId>,
    TGroupId | TId | Exclude<ChildGroupIds<TResult>, TGroupId>,
    TDynamicId | Exclude<ChildDynamicIds<TResult>, TDynamicId>,
    TSchemaContext,
    TBooleanColumnId | Exclude<ChildBooleanColumnIds<TResult>, TBooleanColumnId>,
    TColumnValues & ChildColumnValues<TResult>
  >;
  group<const TId extends string>(
    id: TId,
    build: (builder: this) => void,
  ): BaseSchemaBuilder<
    T,
    TColumnId,
    TGroupId | TId,
    TDynamicId,
    TSchemaContext,
    TBooleanColumnId,
    TColumnValues
  >;
  group<const TId extends string, TResult>(
    id: TId,
    options: GroupOptions<TSchemaContext>,
    build: (builder: this) => TResult,
  ): BaseSchemaBuilder<
    T,
    TColumnId | Exclude<ChildColumnIds<TResult>, TColumnId>,
    TGroupId | TId | Exclude<ChildGroupIds<TResult>, TGroupId>,
    TDynamicId | Exclude<ChildDynamicIds<TResult>, TDynamicId>,
    TSchemaContext,
    TBooleanColumnId | Exclude<ChildBooleanColumnIds<TResult>, TBooleanColumnId>,
    TColumnValues & ChildColumnValues<TResult>
  >;
  group<const TId extends string>(
    id: TId,
    options: GroupOptions<TSchemaContext>,
    build: (builder: this) => void,
  ): BaseSchemaBuilder<
    T,
    TColumnId,
    TGroupId | TId,
    TDynamicId,
    TSchemaContext,
    TBooleanColumnId,
    TColumnValues
  >;
  group<const TId extends string>(
    id: TId,
    optionsOrBuild: GroupOptions<TSchemaContext> | ((builder: this) => unknown),
    maybeBuild?: (builder: this) => unknown,
  ): BaseSchemaBuilder<
    T,
    TColumnId,
    TGroupId | TId,
    TDynamicId,
    TSchemaContext,
    TBooleanColumnId,
    TColumnValues
  > {
    this.groupImpl(id, optionsOrBuild, maybeBuild);
    return this as unknown as BaseSchemaBuilder<
      T,
      TColumnId,
      TGroupId | TId,
      TDynamicId,
      TSchemaContext,
      TBooleanColumnId,
      TColumnValues
    >;
  }

  dynamic<const TId extends string>(
    id: TId,
    build: (builder: this, args: { ctx: TSchemaContext }) => void,
  ): BaseSchemaBuilder<
    T,
    TColumnId,
    TGroupId,
    TDynamicId | TId,
    TSchemaContext,
    TBooleanColumnId,
    TColumnValues
  >;
  dynamic<const TId extends string>(
    id: TId,
    options: DynamicOptions<TSchemaContext>,
    build: (builder: this, args: { ctx: TSchemaContext }) => void,
  ): BaseSchemaBuilder<
    T,
    TColumnId,
    TGroupId,
    TDynamicId | TId,
    TSchemaContext,
    TBooleanColumnId,
    TColumnValues
  >;
  dynamic<const TId extends string>(
    id: TId,
    optionsOrBuild:
      | DynamicOptions<TSchemaContext>
      | ((builder: this, args: { ctx: TSchemaContext }) => void),
    maybeBuild?: (builder: this, args: { ctx: TSchemaContext }) => void,
  ): BaseSchemaBuilder<
    T,
    TColumnId,
    TGroupId,
    TDynamicId | TId,
    TSchemaContext,
    TBooleanColumnId,
    TColumnValues
  > {
    this.dynamicImpl(id, optionsOrBuild, maybeBuild);
    return this as unknown as BaseSchemaBuilder<
      T,
      TColumnId,
      TGroupId,
      TDynamicId | TId,
      TSchemaContext,
      TBooleanColumnId,
      TColumnValues
    >;
  }

  build() {
    return this.buildSchema(this.schemaKind);
  }
}

export class SchemaBuilder<
  T extends object,
  TColumnId extends string = never,
  TGroupId extends string = never,
  TDynamicId extends string = never,
  TSchemaContext extends SchemaContext = unknown,
  TBooleanColumnId extends TColumnId = never,
  TColumnValues = EmptyColumnValues,
> extends BaseSchemaBuilder<
  T,
  TColumnId,
  TGroupId,
  TDynamicId,
  TSchemaContext,
  TBooleanColumnId,
  TColumnValues
> {
  protected readonly schemaKind = "report" as const;
  /** Type-only: tells report and Excel table builders apart, for column sets. */
  declare readonly __schemaKind?: "report";

  static create<T extends object, TContext extends SchemaContext = unknown>() {
    return new SchemaBuilder<T, never, never, never, TContext>();
  }

  protected createChildBuilder(): this {
    return new SchemaBuilder<
      T,
      TColumnId,
      TGroupId,
      TDynamicId,
      TSchemaContext,
      TBooleanColumnId,
      TColumnValues
    >() as this;
  }

  protected buildSchema() {
    return {
      kind: "report" as const,
      columns: [...this.nodes],
      theme: this.currentTheme,
      ...(this.currentRows ? { rows: this.currentRows } : {}),
      ...this.usesField(),
    } satisfies ReportSchemaDefinition<
      T,
      TColumnId,
      TGroupId,
      TDynamicId,
      TSchemaContext,
      TColumnValues
    >;
  }

  /**
   * Typed with its kind, so `.table()` offers report options. The base `build()` typed the kind as
   * `any`, which made every schema take Excel table options such as `totalsRow`.
   */
  override build(): BuiltSchema<
    "report",
    T,
    TColumnId,
    TGroupId,
    TDynamicId,
    TSchemaContext,
    TColumnValues
  > {
    return this.buildSchema() as never;
  }

  /**
   * Adds the columns of a set made with `defineColumns()`. Its ids join this schema's, so later
   * formulas, selection and summaries can use them. The set's row and context must fit this
   * schema's, and its ids must be new here.
   */
  columns<TSet extends ColumnSetLike>(
    set: TSet & ColumnSetCheck<TSet, T, TSchemaContext, TColumnId, TGroupId | TDynamicId, "report">,
  ): SchemaBuilder<
    T,
    TColumnId | ChildColumnIds<TSet>,
    TGroupId | ChildGroupIds<TSet>,
    TDynamicId | ChildDynamicIds<TSet>,
    TSchemaContext,
    TBooleanColumnId | ChildBooleanColumnIds<TSet>,
    TColumnValues & ChildColumnValues<TSet>
  >;
  columns(set: BaseSchemaBuilder<any, any, any, any, any, any, any>): unknown {
    this.columnsImpl(set);
    return this;
  }

  /**
   * Styles whole body rows: `style` is computed when the file is built, with the same arguments as
   * a column's `style`; `conditionalStyle` is one rule Excel evaluates live over the whole table.
   * Call it once, after the columns, so `refs` knows them. A column's own `style`, `format` and
   * `conditionalStyle` win over it.
   */
  rows(
    definition: SchemaRowsDefinition<T, TSchemaContext, TColumnId, TGroupId | TDynamicId>,
  ): this {
    this.rowsImpl(definition as never);
    return this;
  }

  /**
   * Declares the tables this schema's formulas and validation lists read, by the schema of each:
   * `.uses({ rates: ratesSchema })`. Columns declared after it get `tables.rates` in `formula`,
   * `validation` and summary formulas, typed with the columns of `ratesSchema`. The workbook binds
   * each name to one of its tables with the `tables` option of `.table()`. Pass
   * `{ schema, select }` to read only some columns, so a table whose `select` left out the others
   * can be bound.
   */
  uses<const TUses extends Record<string, SchemaUsesInput>>(
    tables: TUses,
  ): SchemaBuilder<
    T,
    TColumnId,
    TGroupId,
    TDynamicId,
    TSchemaContext,
    TBooleanColumnId,
    WithTables<TColumnValues, SchemaUsesShape<TUses>>
  >;
  uses(tables: Record<string, unknown>): unknown {
    this.usesImpl(tables);
    return this;
  }

  column<
    const TId extends string,
    const TDef,
    TAccessor extends Path<T> | (string & {}) | ((context: any, ctx: any) => unknown) = never,
    TTransformed extends CellValue = never,
    TDefault extends CellValue = never,
    TResult extends FormulaValue<TColumnId, TGroupId | TDynamicId> = never,
  >(
    id: TId,
    definition: ValidateColumnKeys<
      TDef,
      ReportColumnKeys<T, TSchemaContext>,
      ReportColumnOptions<T, TSchemaContext>,
      ReportAccessorChecks<T, TAccessor, TSchemaContext, TDef>
    > &
      ColumnInputFor<
        TDef,
        ReportColumnInputs<
          T,
          TId,
          TColumnId,
          TGroupId,
          TDynamicId,
          TBooleanColumnId,
          TSchemaContext,
          TDef,
          TAccessor,
          TTransformed,
          TDefault,
          TResult,
          TablesOfValues<TColumnValues>
        >
      > &
      NumericVisualCheck<TDef, CheckedCellValue<T, TDef>> &
      PlaceCheck<TDef, TColumnId | TGroupId | TDynamicId>,
  ): SchemaBuilder<
    T,
    TColumnId | TId,
    TGroupId,
    TDynamicId,
    TSchemaContext,
    TBooleanColumnId | BooleanColumnIdOf<TDef, TId>,
    WithColumnValue<
      TColumnValues,
      TId,
      ColumnValueOf<T, TDef, TAccessor, TTransformed, TDefault, TResult>
    >
  >;
  column(id: string, definition: object): unknown {
    this.assertPlacement(id, (definition as { place?: ColumnPlacement }).place);
    this.ensureIdAvailable(id);
    this.addColumnNode(normalizeColumnDefinition(id, definition as any));
    return this;
  }

  override group<const TId extends string, TResult>(
    id: TId,
    build: (builder: this) => TResult,
  ): SchemaBuilder<
    T,
    TColumnId | Exclude<ChildColumnIds<TResult>, TColumnId>,
    TGroupId | TId | Exclude<ChildGroupIds<TResult>, TGroupId>,
    TDynamicId | Exclude<ChildDynamicIds<TResult>, TDynamicId>,
    TSchemaContext,
    TBooleanColumnId | Exclude<ChildBooleanColumnIds<TResult>, TBooleanColumnId>,
    TColumnValues & ChildColumnValues<TResult>
  >;
  override group<const TId extends string>(
    id: TId,
    build: (builder: this) => void,
  ): SchemaBuilder<
    T,
    TColumnId,
    TGroupId | TId,
    TDynamicId,
    TSchemaContext,
    TBooleanColumnId,
    TColumnValues
  >;
  override group<const TId extends string, TResult>(
    id: TId,
    options: GroupOptions<TSchemaContext>,
    build: (builder: this) => TResult,
  ): SchemaBuilder<
    T,
    TColumnId | Exclude<ChildColumnIds<TResult>, TColumnId>,
    TGroupId | TId | Exclude<ChildGroupIds<TResult>, TGroupId>,
    TDynamicId | Exclude<ChildDynamicIds<TResult>, TDynamicId>,
    TSchemaContext,
    TBooleanColumnId | Exclude<ChildBooleanColumnIds<TResult>, TBooleanColumnId>,
    TColumnValues & ChildColumnValues<TResult>
  >;
  override group<const TId extends string>(
    id: TId,
    options: GroupOptions<TSchemaContext>,
    build: (builder: this) => void,
  ): SchemaBuilder<
    T,
    TColumnId,
    TGroupId | TId,
    TDynamicId,
    TSchemaContext,
    TBooleanColumnId,
    TColumnValues
  >;
  override group<const TId extends string>(
    id: TId,
    optionsOrBuild: GroupOptions<TSchemaContext> | ((builder: this) => unknown),
    maybeBuild?: (builder: this) => unknown,
  ): any {
    this.groupImpl(id, optionsOrBuild, maybeBuild);
    return this as unknown as SchemaBuilder<
      T,
      TColumnId,
      TGroupId | TId,
      TDynamicId,
      TSchemaContext,
      TBooleanColumnId,
      TColumnValues
    >;
  }

  override dynamic<const TId extends string>(
    id: TId,
    build: (builder: this, args: { ctx: TSchemaContext }) => void,
  ): SchemaBuilder<
    T,
    TColumnId,
    TGroupId,
    TDynamicId | TId,
    TSchemaContext,
    TBooleanColumnId,
    TColumnValues
  >;
  override dynamic<const TId extends string>(
    id: TId,
    options: DynamicOptions<TSchemaContext>,
    build: (builder: this, args: { ctx: TSchemaContext }) => void,
  ): SchemaBuilder<
    T,
    TColumnId,
    TGroupId,
    TDynamicId | TId,
    TSchemaContext,
    TBooleanColumnId,
    TColumnValues
  >;
  override dynamic<const TId extends string>(
    id: TId,
    optionsOrBuild:
      | DynamicOptions<TSchemaContext>
      | ((builder: this, args: { ctx: TSchemaContext }) => void),
    maybeBuild?: (builder: this, args: { ctx: TSchemaContext }) => void,
  ): SchemaBuilder<
    T,
    TColumnId,
    TGroupId,
    TDynamicId | TId,
    TSchemaContext,
    TBooleanColumnId,
    TColumnValues
  > {
    this.dynamicImpl(id, optionsOrBuild, maybeBuild);
    return this as unknown as SchemaBuilder<
      T,
      TColumnId,
      TGroupId,
      TDynamicId | TId,
      TSchemaContext,
      TBooleanColumnId,
      TColumnValues
    >;
  }
}

export class ExcelTableSchemaBuilder<
  T extends object,
  TColumnId extends string = never,
  TGroupId extends string = never,
  TDynamicId extends string = never,
  TSchemaContext extends SchemaContext = unknown,
  TBooleanColumnId extends TColumnId = never,
  TColumnValues = EmptyColumnValues,
> extends BaseSchemaBuilder<
  T,
  TColumnId,
  TGroupId,
  TDynamicId,
  TSchemaContext,
  TBooleanColumnId,
  TColumnValues
> {
  protected readonly schemaKind = "excel-table" as const;
  /** Type-only: tells report and Excel table builders apart, for column sets. */
  declare readonly __schemaKind?: "excel-table";

  static create<T extends object, TContext extends SchemaContext = unknown>() {
    return new ExcelTableSchemaBuilder<T, never, never, never, TContext>();
  }

  protected createChildBuilder(): this {
    return new ExcelTableSchemaBuilder<
      T,
      TColumnId,
      TGroupId,
      TDynamicId,
      TSchemaContext,
      TBooleanColumnId,
      TColumnValues
    >() as this;
  }

  protected buildSchema() {
    return {
      kind: "excel-table" as const,
      columns: [...this.nodes],
      theme: this.currentTheme,
      ...(this.currentRows ? { rows: this.currentRows } : {}),
      ...this.usesField(),
    } satisfies ExcelTableSchemaDefinition<
      T,
      TColumnId,
      TGroupId,
      TDynamicId,
      TSchemaContext,
      TColumnValues
    >;
  }

  /** Typed with its kind, so `.table()` offers Excel table options. */
  override build(): BuiltSchema<
    "excel-table",
    T,
    TColumnId,
    TGroupId,
    TDynamicId,
    TSchemaContext,
    TColumnValues
  > {
    return this.buildSchema() as never;
  }

  /**
   * Adds the columns of a set made with `defineColumns()`. Its ids join this schema's, so later
   * formulas, selection and summaries can use them. The set's row and context must fit this
   * schema's, and its ids must be new here.
   */
  columns<TSet extends ColumnSetLike>(
    set: TSet &
      ColumnSetCheck<TSet, T, TSchemaContext, TColumnId, TGroupId | TDynamicId, "excel-table">,
  ): ExcelTableSchemaBuilder<
    T,
    TColumnId | ChildColumnIds<TSet>,
    TGroupId | ChildGroupIds<TSet>,
    TDynamicId | ChildDynamicIds<TSet>,
    TSchemaContext,
    TBooleanColumnId | ChildBooleanColumnIds<TSet>,
    TColumnValues & ChildColumnValues<TSet>
  >;
  columns(set: BaseSchemaBuilder<any, any, any, any, any, any, any>): unknown {
    this.columnsImpl(set);
    return this;
  }

  /**
   * Styles whole body rows: `style` is computed when the file is built, with the same arguments as
   * a column's `style`; `conditionalStyle` is one rule Excel evaluates live over the whole table.
   * Call it once, after the columns, so `refs` knows them. A column's own `style`, `format` and
   * `conditionalStyle` win over it.
   */
  rows(
    definition: SchemaRowsDefinition<T, TSchemaContext, TColumnId, TGroupId | TDynamicId>,
  ): this {
    this.rowsImpl(definition as never);
    return this;
  }

  /**
   * Declares the tables this schema's formulas and validation lists read, by the schema of each:
   * `.uses({ rates: ratesSchema })`. Columns declared after it get `tables.rates` in `formula`,
   * `validation` and summary formulas, typed with the columns of `ratesSchema`. The workbook binds
   * each name to one of its tables with the `tables` option of `.table()`. Pass
   * `{ schema, select }` to read only some columns, so a table whose `select` left out the others
   * can be bound.
   */
  uses<const TUses extends Record<string, SchemaUsesInput>>(
    tables: TUses,
  ): ExcelTableSchemaBuilder<
    T,
    TColumnId,
    TGroupId,
    TDynamicId,
    TSchemaContext,
    TBooleanColumnId,
    WithTables<TColumnValues, SchemaUsesShape<TUses>>
  >;
  uses(tables: Record<string, unknown>): unknown {
    this.usesImpl(tables);
    return this;
  }

  column<
    const TId extends string,
    const TDef,
    TAccessor extends Path<T> | (string & {}) | ((context: any, ctx: any) => unknown) = never,
    TTransformed extends PrimitiveCellValue = never,
    TDefault extends PrimitiveCellValue = never,
    TResult extends FormulaValue<TColumnId, TGroupId | TDynamicId> = never,
  >(
    id: TId,
    definition: ValidateColumnKeys<
      TDef,
      ExcelTableColumnKeys<T, TSchemaContext>,
      ExcelTableColumnOptions<T, TSchemaContext>,
      ExcelTableAccessorChecks<T, TAccessor, TSchemaContext, TDef>
    > &
      ColumnInputFor<
        TDef,
        ExcelTableColumnInputs<
          T,
          TId,
          TColumnId,
          TGroupId,
          TDynamicId,
          TBooleanColumnId,
          TSchemaContext,
          TDef,
          TAccessor,
          TTransformed,
          TDefault,
          TResult,
          TablesOfValues<TColumnValues>
        >
      > &
      NumericVisualCheck<TDef, CheckedCellValue<T, TDef>> &
      PlaceCheck<TDef, TColumnId | TGroupId | TDynamicId>,
  ): ExcelTableSchemaBuilder<
    T,
    TColumnId | TId,
    TGroupId,
    TDynamicId,
    TSchemaContext,
    TBooleanColumnId | BooleanColumnIdOf<TDef, TId>,
    WithColumnValue<
      TColumnValues,
      TId,
      ColumnValueOf<T, TDef, TAccessor, TTransformed, TDefault, TResult>
    >
  >;
  column(id: string, definition: object): unknown {
    this.assertPlacement(id, (definition as { place?: ColumnPlacement }).place);
    this.ensureIdAvailable(id);
    this.addColumnNode(normalizeColumnDefinition(id, definition as any));
    return this;
  }

  override group<const TId extends string, TResult>(
    id: TId,
    build: (builder: this) => TResult,
  ): ExcelTableSchemaBuilder<
    T,
    TColumnId | Exclude<ChildColumnIds<TResult>, TColumnId>,
    TGroupId | TId | Exclude<ChildGroupIds<TResult>, TGroupId>,
    TDynamicId | Exclude<ChildDynamicIds<TResult>, TDynamicId>,
    TSchemaContext,
    TBooleanColumnId | Exclude<ChildBooleanColumnIds<TResult>, TBooleanColumnId>,
    TColumnValues & ChildColumnValues<TResult>
  >;
  override group<const TId extends string>(
    id: TId,
    build: (builder: this) => void,
  ): ExcelTableSchemaBuilder<
    T,
    TColumnId,
    TGroupId | TId,
    TDynamicId,
    TSchemaContext,
    TBooleanColumnId,
    TColumnValues
  >;
  override group<const TId extends string, TResult>(
    id: TId,
    options: GroupOptions<TSchemaContext>,
    build: (builder: this) => TResult,
  ): ExcelTableSchemaBuilder<
    T,
    TColumnId | Exclude<ChildColumnIds<TResult>, TColumnId>,
    TGroupId | TId | Exclude<ChildGroupIds<TResult>, TGroupId>,
    TDynamicId | Exclude<ChildDynamicIds<TResult>, TDynamicId>,
    TSchemaContext,
    TBooleanColumnId | Exclude<ChildBooleanColumnIds<TResult>, TBooleanColumnId>,
    TColumnValues & ChildColumnValues<TResult>
  >;
  override group<const TId extends string>(
    id: TId,
    options: GroupOptions<TSchemaContext>,
    build: (builder: this) => void,
  ): ExcelTableSchemaBuilder<
    T,
    TColumnId,
    TGroupId | TId,
    TDynamicId,
    TSchemaContext,
    TBooleanColumnId,
    TColumnValues
  >;
  override group<const TId extends string>(
    id: TId,
    optionsOrBuild: GroupOptions<TSchemaContext> | ((builder: this) => unknown),
    maybeBuild?: (builder: this) => unknown,
  ): any {
    this.groupImpl(id, optionsOrBuild, maybeBuild);
    return this as unknown as ExcelTableSchemaBuilder<
      T,
      TColumnId,
      TGroupId | TId,
      TDynamicId,
      TSchemaContext,
      TBooleanColumnId,
      TColumnValues
    >;
  }

  override dynamic<const TId extends string>(
    id: TId,
    build: (builder: this, args: { ctx: TSchemaContext }) => void,
  ): ExcelTableSchemaBuilder<
    T,
    TColumnId,
    TGroupId,
    TDynamicId | TId,
    TSchemaContext,
    TBooleanColumnId,
    TColumnValues
  >;
  override dynamic<const TId extends string>(
    id: TId,
    options: DynamicOptions<TSchemaContext>,
    build: (builder: this, args: { ctx: TSchemaContext }) => void,
  ): ExcelTableSchemaBuilder<
    T,
    TColumnId,
    TGroupId,
    TDynamicId | TId,
    TSchemaContext,
    TBooleanColumnId,
    TColumnValues
  >;
  override dynamic<const TId extends string>(
    id: TId,
    optionsOrBuild:
      | DynamicOptions<TSchemaContext>
      | ((builder: this, args: { ctx: TSchemaContext }) => void),
    maybeBuild?: (builder: this, args: { ctx: TSchemaContext }) => void,
  ): ExcelTableSchemaBuilder<
    T,
    TColumnId,
    TGroupId,
    TDynamicId | TId,
    TSchemaContext,
    TBooleanColumnId,
    TColumnValues
  > {
    this.dynamicImpl(id, optionsOrBuild, maybeBuild);
    return this as unknown as ExcelTableSchemaBuilder<
      T,
      TColumnId,
      TGroupId,
      TDynamicId | TId,
      TSchemaContext,
      TBooleanColumnId,
      TColumnValues
    >;
  }
}

export type TypedPath<T extends object> = Path<T>;

/** What `.columns()` accepts: a builder made with `defineColumns()` (checked by `ColumnSetCheck`). */
export interface ColumnSetLike {
  readonly __schemaKind?: SchemaKind;
}

type ColumnSetRow<TSet> =
  TSet extends BaseSchemaBuilder<infer TRow, any, any, any, any, any> ? TRow : never;
type ColumnSetContext<TSet> =
  TSet extends BaseSchemaBuilder<any, any, any, any, infer TContext, any> ? TContext : never;
type ColumnSetKind<TSet> = TSet extends { readonly __schemaKind?: infer TKind } ? TKind : never;

/** Keys of `TNeeded` that `TGiven` lacks or holds with another type. */
type MismatchedKeys<TGiven, TNeeded> = {
  [K in keyof TNeeded]-?: K extends keyof TGiven
    ? [TGiven[K]] extends [TNeeded[K]]
      ? never
      : K
    : K;
}[keyof TNeeded] &
  string;

/**
 * `unknown` when a column set fits a schema, else the reason: the set's mode, the row fields or
 * context fields it reads, or ids the schema already has.
 */
type ColumnSetCheck<
  TSet,
  T,
  TContext,
  TColumnId extends string,
  TScopeId extends string,
  TKind extends SchemaKind,
> = [ColumnSetKind<TSet>] extends [TKind]
  ? [MismatchedKeys<T, ColumnSetRow<TSet>>] extends [never]
    ? [MismatchedKeys<TContext, ColumnSetContext<TSet>>] extends [never]
      ? [ColumnSetDuplicateIds<TSet, TColumnId, TScopeId>] extends [never]
        ? unknown
        : ErrorMessage<`Ids in a column set must be new in the schema. Already declared: ${JoinUnion<ColumnSetDuplicateIds<TSet, TColumnId, TScopeId>>}`>
      : ErrorMessage<`The column set reads context fields that this schema's context lacks or types differently: ${JoinUnion<MismatchedKeys<TContext, ColumnSetContext<TSet>>>}`>
    : ErrorMessage<`The column set reads row fields that this schema's row lacks or types differently: ${JoinUnion<MismatchedKeys<T, ColumnSetRow<TSet>>>}`>
  : ErrorMessage<`This column set was defined for ${ColumnSetKind<TSet> & string} schemas: define it with defineColumns<Row>(${TKind extends "excel-table" ? '{ mode: "excel-table" }' : ""}) to use it here`>;

/** Column ids the set repeats, and group or dynamic ids it repeats. */
type ColumnSetDuplicateIds<TSet, TColumnId extends string, TScopeId extends string> =
  | Extract<ChildColumnIds<TSet>, TColumnId>
  | Extract<ChildGroupIds<TSet> | ChildDynamicIds<TSet>, TScopeId>;

type ChildColumnIds<TBuilder> =
  TBuilder extends BaseSchemaBuilder<any, infer TColumnId, any, any, any, any> ? TColumnId : never;

type ChildGroupIds<TBuilder> =
  TBuilder extends BaseSchemaBuilder<any, any, infer TGroupId, any, any, any> ? TGroupId : never;

type ChildDynamicIds<TBuilder> =
  TBuilder extends BaseSchemaBuilder<any, any, any, infer TDynamicId, any, any>
    ? TDynamicId
    : never;

type ChildColumnValues<TBuilder> =
  TBuilder extends BaseSchemaBuilder<any, any, any, any, any, any, infer TColumnValues>
    ? TColumnValues
    : EmptyColumnValues;

type ChildBooleanColumnIds<TBuilder> =
  TBuilder extends BaseSchemaBuilder<any, any, any, any, any, infer TBooleanColumnId>
    ? TBooleanColumnId
    : never;
