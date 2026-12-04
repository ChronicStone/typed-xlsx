import type { PrimitiveCellValue, SchemaContext } from "../schema/builder";

/** A cell note (the yellow box Excel shows when the pointer rests on a cell). */
export interface CellNote {
  text: string;
  /** Name shown as the note's author. */
  author?: string;
}

export interface RowNoteContext<T extends object, TContext extends SchemaContext = SchemaContext> {
  row: T;
  rowIndex: number;
  subRowIndex: number;
  ctx: TContext;
  /** Value written in the cell. */
  value: PrimitiveCellValue;
}

export type BoundRowNoteContext<
  T extends object,
  TContext extends SchemaContext = SchemaContext,
> = T & RowNoteContext<T, TContext>;

/**
 * Note on the column's body cells: the same text on every cell, or one per cell from a callback.
 * Return `undefined`, `null` or `""` for a cell without a note.
 */
export type NoteInput<T extends object, TContext extends SchemaContext = SchemaContext> =
  | string
  | CellNote
  | ((context: BoundRowNoteContext<T, TContext>) => string | CellNote | null | undefined);

/** Note on the column's header cell. */
export type HeaderNoteInput = string | CellNote;

export interface ResolvedCellNote {
  text: string;
  author?: string;
}

export function resolveNoteValue(
  value: string | CellNote | null | undefined,
): ResolvedCellNote | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value === "string") return value ? { text: value } : undefined;
  return value.text ? { text: value.text, author: value.author } : undefined;
}
