import type { ErrorMessage, JoinUnion, ValidateKeys } from "../core/type-errors";
import type { ImageData, ImageMediaType } from "../image/types";
import type { RichText } from "../rich-text";
import type { SpreadsheetTheme } from "../styles/theme";
import type { CellStyle } from "../styles/types";
import type { FormulaFunctions, FormulaOperand } from "../formula/expr";
import type { FormulaTable } from "../formula/tables";
import type { ChartTableIdsOf, ChartTableShape, GroupedChartTableShape } from "../chart/types";

// ── Values ───────────────────────────────────────────────────────────────────

/** A static value shown in a field or a KPI. */
export type BlockValue = string | number | boolean | Date | null;

/**
 * A value computed in TypeScript over a table's records as the file is built, made by
 * `refs.table(id).reduce(...)` or a streamed table's `reduce(...)`. The cell holds the value only.
 */
export interface BlockReduced {
  readonly kind: "block-reduce";
}

/**
 * How `reduce` folds a table's records into one value: `init` gives the starting accumulator,
 * `step` is called once per record, in the order the records are written, and `finalize` turns the
 * accumulator into the value shown. Without `finalize`, the accumulator is the value.
 */
export interface BlockReduceDefinition<TRow, TAcc> {
  init: () => TAcc;
  /** Called once per record, with the record as given to the table and its 0-based index. */
  step: (accumulator: TAcc, row: TRow, rowIndex: number) => TAcc;
  /** Turns the accumulator into the value shown: text, a number, a boolean, a date or null. */
  finalize?: (accumulator: TAcc) => BlockValue;
}

/** `finalize` is required when the accumulator is not itself a value a cell can show. */
type BlockReduceFinalize<TAcc> = [TAcc] extends [BlockValue]
  ? unknown
  : { finalize: (accumulator: TAcc) => BlockValue };

/**
 * A KPI value Excel computes: any formula over the columns of declared tables, the same column
 * object schema formulas get from `tables`: `refs.table("sales").column("revenue").sum()`, or
 * `fx.safeDiv(revenue.sum(), orders.countA())`. The file also stores the value computed at export
 * time, as `formulaValues` says.
 */
export type BlockFormula = FormulaOperand<never, never, any>;

/**
 * A table declared earlier in the chain, for field and KPI values: the column object of
 * `tables.<name>` in schema formulas, for a formula Excel computes, and `reduce` for a value
 * computed in TypeScript.
 */
export interface BlockTable<
  TColumns = Record<string, unknown>,
  TRow = unknown,
> extends FormulaTable<TColumns, never, never> {
  /**
   * A value computed in TypeScript as the file is built, by folding the table's records, the
   * twin of a summary row's `s.cell({ init, step, finalize })`. The cell holds the value, not a
   * formula. `step` gets each record as given to the table: once per record, also when the table
   * expands it into sub-rows, and only records in a table with `groupBy`.
   *
   * @example
   * refs.table("orders").reduce({ init: () => 0, step: (late, row) => late + (row.late ? 1 : 0) })
   */
  reduce<TAcc>(
    definition: BlockReduceDefinition<TRow, TAcc> & BlockReduceFinalize<TAcc>,
  ): BlockReduced;
}

type BlockTableOf<TBook, TSheet extends string, TTable extends string> = TSheet extends keyof TBook
  ? TTable extends keyof TBook[TSheet]
    ? TBook[TSheet][TTable] extends ChartTableShape<infer TColumns, any, infer TRow>
      ? BlockTable<TColumns, TRow>
      : TBook[TSheet][TTable] extends GroupedChartTableShape<infer TColumns, infer TRow>
        ? BlockTable<TColumns, TRow>
        : never
    : never
  : never;

export interface BlockSheetRefs<TBook, TSheet extends string> {
  /** A table of this sheet, declared earlier in the chain. */
  table<const TTable extends ChartTableIdsOf<TBook, TSheet>>(
    tableId: TTable,
  ): BlockTableOf<TBook, TSheet, TTable>;
}

/**
 * Tables declared earlier in the chain, for KPI values. `refs.table(id)` looks on the current
 * sheet; `refs.sheet(name).table(id)` on another one.
 */
export interface BlockRefs<TBook, TSheet extends string> extends BlockSheetRefs<TBook, TSheet> {
  sheet<const TOtherSheet extends keyof TBook & string>(
    sheetName: TOtherSheet,
  ): BlockSheetRefs<TBook, TOtherSheet>;
}

// ── Options ──────────────────────────────────────────────────────────────────

/**
 * Where a block sits, next to a table or block declared earlier on the same sheet:
 * - `above` / `below`: on its own rows, right above or below the rows of the target, starting at
 *   its first column.
 * - `leftOf` / `rightOf`: on the target's rows, beside it, top-aligned.
 */
export type BlockPlace<TId extends string = string> =
  | { above: TId; below?: never; leftOf?: never; rightOf?: never }
  | { below: TId; above?: never; leftOf?: never; rightOf?: never }
  | { leftOf: TId; above?: never; below?: never; rightOf?: never }
  | { rightOf: TId; above?: never; below?: never; leftOf?: never };

export interface BlockLogo {
  /** PNG or JPEG bytes. */
  data: ImageData;
  /** Read from the bytes when left out. */
  mediaType?: ImageMediaType;
  /** Height in pixels. @defaultValue 40 */
  height?: number;
  /** Width in pixels. Defaults to the image's own aspect ratio at `height`. */
  width?: number;
  /** Text for screen readers. */
  alt?: string;
}

/**
 * A field or KPI value: a static value, a formula Excel computes such as
 * `refs.table("t").column("total").sum()`, or a value computed in TypeScript with
 * `refs.table("t").reduce(...)`.
 */
export type BlockValueInput = BlockValue | BlockFormula | BlockReduced;

export interface BlockField {
  label: string;
  /**
   * A static value, a formula over table columns such as `refs.table("t").column("date").max()`,
   * or a value computed in TypeScript with `refs.table("t").reduce(...)`.
   */
  value: BlockValueInput;
  /** Excel number format, such as `"yyyy-mm-dd"` or `"#,##0.00"`. */
  format?: string;
  /** Style of the value cell, over the theme's `blockFieldValue`. */
  style?: CellStyle;
}

export interface BlockKpi {
  label: string;
  /**
   * A static value, a formula over table columns such as `refs.table("t").column("total").sum()`,
   * written as a live Excel formula, or a value computed in TypeScript with
   * `refs.table("t").reduce(...)`.
   */
  value: BlockValueInput;
  /** Excel number format, such as `"#,##0.00"` or `"0.0%"`. */
  format?: string;
  /** Style of the value cell, over the theme's `blockKpiValue`. */
  style?: CellStyle;
}

/** Per-block overrides of the theme's block slots. */
export interface BlockStyles {
  title?: CellStyle;
  subtitle?: CellStyle;
  fieldLabel?: CellStyle;
  fieldValue?: CellStyle;
  kpiLabel?: CellStyle;
  kpiValue?: CellStyle;
}

export interface BlockSpec<
  TPlaceId extends string = string,
  TFields extends readonly BlockField[] = readonly BlockField[],
  TKpis extends readonly BlockKpi[] = readonly BlockKpi[],
> {
  /**
   * Where the block sits. Left out, it takes the next slot of the sheet's layout, like a table.
   */
  place?: BlockPlace<TPlaceId>;
  /** An image on the block's first row. */
  logo?: BlockLogo;
  title?: string | RichText;
  subtitle?: string | RichText;
  /** Label and value lines, such as the period or the filters applied. */
  fields?: TFields;
  /** Figures shown large, side by side, wrapping to a new line when the block is full. */
  kpis?: TKpis;
  /**
   * Width in sheet columns. Placed above or below a table, the block spans that table's columns;
   * otherwise it takes the columns its content needs.
   */
  width?: number;
  /** Most KPIs on one line. Defaults to as many as the block's width holds. */
  kpisPerRow?: number;
  /** Theme of the block. Defaults to the theme of the table it is placed against. */
  theme?: SpreadsheetTheme;
  /** Overrides of the theme's block slots for this block. */
  style?: BlockStyles;
}

/** Marks a block in the chain's registry, so `place` can target it and ids stay unique. */
export interface BlockShape {
  readonly kind: "block";
}

/** Ids `place` can target: the tables and blocks of the sheet. Pivots are placed on their own. */
export type BlockPlaceIdsOf<TBook, TSheet extends string> = TSheet extends keyof TBook
  ? {
      [K in keyof TBook[TSheet]]: TBook[TSheet][K] extends
        | ChartTableShape
        | GroupedChartTableShape
        | BlockShape
        ? K
        : never;
    }[keyof TBook[TSheet]] &
      string
  : never;

export type BlockIdGuard<
  TBlock extends string,
  TBook,
  TSheet extends string,
> = string extends TBlock
  ? unknown
  : TSheet extends keyof TBook
    ? TBlock extends keyof TBook[TSheet]
      ? { readonly [P in `✗ "${TBlock}" is already used on this sheet`]: true }
      : unknown
    : unknown;

/**
 * Checks the keys of each item, keeping the values the item gives: an intersection with the
 * item's own type would turn a bad key into `never` and hide which key it was.
 */
type CheckItems<TItems, TAllowed extends PropertyKey, TLabel extends string> = {
  [I in keyof TItems]: {
    [K in keyof TItems[I]]: K extends TAllowed
      ? TItems[I][K]
      : ErrorMessage<`'${K & string}' is not ${TLabel}. Options: ${JoinUnion<TAllowed>}`>;
  };
};

/**
 * The block as the callback must return it. Unknown keys are reported at the key, also inside
 * `fields` and `kpis`: a spec returned from a callback skips TypeScript's own check for unknown
 * keys, so a typo such as `titel` would otherwise pass.
 */
export type CheckedBlockSpec<TPlaceId extends string, TSpec, TFields, TKpis> = Omit<
  BlockSpec<TPlaceId>,
  "fields" | "kpis"
> &
  ValidateKeys<TSpec, keyof BlockSpec, "a block option"> & {
    fields?: CheckItems<TFields, keyof BlockField, "a field option"> & readonly BlockField[];
    kpis?: CheckItems<TKpis, keyof BlockKpi, "a KPI option"> & readonly BlockKpi[];
  };

/**
 * The callback `.block()` takes: it builds the block, reading tables through `refs`, with the
 * formula helpers of schema formulas in `fx` (`fx.safeDiv`, `fx.round`, …).
 */
export type BlockBuild<TBook, TSheet extends string, TSpec, TFields, TKpis> = (args: {
  refs: BlockRefs<TBook, TSheet>;
  fx: FormulaFunctions<never, never>;
}) => CheckedBlockSpec<BlockPlaceIdsOf<TBook, TSheet>, TSpec, TFields, TKpis>;
