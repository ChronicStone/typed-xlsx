import { toCellRef } from "../../ooxml/cells";
import type { NoteAuthors, WorksheetNote } from "../../ooxml/comments";
import { resolveNoteValue, type HeaderNoteInput, type ResolvedCellNote } from "../../notes/types";
import { fitCellText, type TextOverflowPolicy } from "./limits";

/** A body-cell note of a table, at its row and column inside the table body. */
export interface TableNote extends ResolvedCellNote {
  /** Body row, counted from 1 like the table's hyperlinks and images. */
  row: number;
  column: number;
}

/** Places a note on the sheet, fitting its text to Excel's limit. */
export function toWorksheetNote(
  note: ResolvedCellNote & { row: number; column: number },
  authors: NoteAuthors,
  textOverflow: TextOverflowPolicy | undefined,
): WorksheetNote {
  return {
    row: note.row,
    column: note.column,
    text: fitCellText(`${toCellRef(note.row, note.column)} (note)`, note.text, textOverflow),
    authorId: authors.id(note.author),
  };
}

/** Notes on the header cells of one table placed on a sheet. */
export function positionHeaderNotes(params: {
  columns: ReadonlyArray<{ headerNote?: HeaderNoteInput }>;
  headerRow: number;
  columnOffset: number;
  authors: NoteAuthors;
  textOverflow: TextOverflowPolicy | undefined;
}): WorksheetNote[] {
  return params.columns.flatMap((column, columnIndex) => {
    const note = resolveNoteValue(column.headerNote);
    return note
      ? [
          toWorksheetNote(
            { ...note, row: params.headerRow, column: params.columnOffset + columnIndex },
            params.authors,
            params.textOverflow,
          ),
        ]
      : [];
  });
}
