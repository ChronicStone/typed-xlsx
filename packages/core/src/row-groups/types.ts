import type { CellStyle } from "../styles/types";
import type { ErrorMessage } from "../core/type-errors";

/** What a group label is built from. */
export interface RowGroupLabelContext<TKey = unknown, TContext = unknown> {
  /** The value the group's rows share in the grouped column. `null` for empty values. */
  key: TKey | null;
  /** Records in the group. */
  count: number;
  /** 0 for the first `groupBy` entry, 1 for the next, and so on. */
  level: number;
  ctx: TContext;
}

/** Streamed rows: the label is written before the group's rows arrive, so there is no count. */
export type StreamRowGroupLabelContext<TKey = unknown, TContext = unknown> = Omit<
  RowGroupLabelContext<TKey, TContext>,
  "count"
>;

/** Styles merged over the theme's `rowGroupHeader` and `rowGroupSubtotal` slots for one level. */
export interface RowGroupStyles {
  header?: CellStyle;
  subtotal?: CellStyle;
}

interface RowGroupLevelBase<TColumnId extends string> {
  /** The column whose value groups the rows. */
  column: TColumnId;
  /**
   * Writes one subtotal row per summary row of the schema after each group. Columns summarized
   * with `sum`, `average`, `count`, `min` or `max` get a `SUBTOTAL()` over the group.
   *
   * @defaultValue false
   */
  subtotals?: boolean;
  /**
   * Writes the groups folded: only the label row (and the subtotal rows) show until a reader
   * clicks the outline button.
   *
   * @defaultValue false
   */
  collapsed?: boolean;
  /** Starts each group of this level on a new printed page. */
  pageBreak?: boolean;
  style?: RowGroupStyles;
}

/** One `groupBy` entry of a buffered table. */
export interface RowGroupLevel<
  TColumnId extends string,
  TKey,
  TContext = unknown,
> extends RowGroupLevelBase<TColumnId> {
  /** Text of the group's label row. Default: the key as text, `(blank)` for empty values. */
  label?: (context: RowGroupLabelContext<TKey, TContext>) => string;
  /**
   * Text of this level's subtotal rows, in place of the summary row's label cells (`s.label()`).
   * When the summary row has no label cell, it goes in the row's first visible cell if that cell is
   * empty. The grand total row keeps the schema's label. Needs `subtotals: true`.
   */
  subtotalLabel?: string | ((context: RowGroupLabelContext<TKey, TContext>) => string);
  /**
   * Order of the groups. Default: the order in which each key first appears. Rows keep their order
   * inside a group either way.
   */
  sort?: "asc" | "desc" | ((left: TKey | null, right: TKey | null) => number);
}

/** One `groupBy` entry of a streamed table, whose rows must arrive sorted by every level. */
export interface StreamRowGroupLevel<
  TColumnId extends string,
  TKey,
  TContext = unknown,
> extends RowGroupLevelBase<TColumnId> {
  /** Text of the group's label row. Default: the key as text, `(blank)` for empty values. */
  label?: (context: StreamRowGroupLabelContext<TKey, TContext>) => string;
  /**
   * Text of this level's subtotal rows, in place of the summary row's label cells (`s.label()`).
   * When the summary row has no label cell, it goes in the row's first visible cell if that cell is
   * empty. The grand total row keeps the schema's label. Needs `subtotals: true`. Subtotal rows are
   * written once the group's rows have arrived, so `count` is known here.
   */
  subtotalLabel?: string | ((context: RowGroupLabelContext<TKey, TContext>) => string);
  /** Reported with its reason, rather than as an unknown key: streamed rows are not kept. */
  sort?: ErrorMessage<"'sort' is not available on a streamed table: its rows are not kept, so they must arrive sorted by every groupBy level">;
}

/** Excel folds rows in at most 7 outline levels. */
export type RowGroupLevels<TLevel> =
  | readonly []
  | readonly [TLevel]
  | readonly [TLevel, TLevel]
  | readonly [TLevel, TLevel, TLevel]
  | readonly [TLevel, TLevel, TLevel, TLevel]
  | readonly [TLevel, TLevel, TLevel, TLevel, TLevel]
  | readonly [TLevel, TLevel, TLevel, TLevel, TLevel, TLevel]
  | readonly [TLevel, TLevel, TLevel, TLevel, TLevel, TLevel, TLevel]
  // An 8th entry is reported on that entry, with the reason.
  | readonly [
      TLevel,
      TLevel,
      TLevel,
      TLevel,
      TLevel,
      TLevel,
      TLevel,
      ErrorMessage<"groupBy takes at most 7 levels: Excel folds rows in 7 outline levels">,
      ...unknown[],
    ];

type RowGroupKey<TValue> = TValue extends readonly (infer TItem)[] ? TItem : TValue;

/** `groupBy` of a buffered table whose columns hold `TValues`. */
export type TableGroupBy<TValues, TContext = unknown> = RowGroupLevels<
  {
    [C in keyof TValues & string]: RowGroupLevel<
      C,
      Exclude<RowGroupKey<TValues[C]>, null | undefined>,
      TContext
    >;
  }[keyof TValues & string]
>;

/** `groupBy` of a streamed table whose columns hold `TValues`. */
export type StreamTableGroupBy<TValues, TContext = unknown> = RowGroupLevels<
  {
    [C in keyof TValues & string]: StreamRowGroupLevel<
      C,
      Exclude<RowGroupKey<TValues[C]>, null | undefined>,
      TContext
    >;
  }[keyof TValues & string]
>;

/** A `groupBy` entry as the writers read it, whatever the schema. */
export type AnyRowGroupLevel = {
  column: string;
  label?: (context: any) => string;
  subtotalLabel?: string | ((context: any) => string);
  subtotals?: boolean;
  collapsed?: boolean;
  pageBreak?: boolean;
  sort?: "asc" | "desc" | ((left: any, right: any) => number);
  style?: RowGroupStyles;
};
