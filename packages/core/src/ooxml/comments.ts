import { toCellRef } from "./cells";
import { textElement, xmlElement, xmlEscape } from "./xml";

export const COMMENTS_RELATIONSHIP =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments";
export const VML_DRAWING_RELATIONSHIP =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships/vmlDrawing";
export const COMMENTS_CONTENT_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.comments+xml";
export const VML_DRAWING_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.vmlDrawing";
export const COMMENTS_REL_ID = "rIdComments1";
export const VML_DRAWING_REL_ID = "rIdVml1";

/** A note at a worksheet cell, ready to write. */
export interface WorksheetNote {
  row: number;
  column: number;
  text: string;
  /** Index in the authors list, or `NO_AUTHOR`. */
  authorId: number;
}

/** Author id of a note without an author: it points at the empty author written last. */
export const NO_AUTHOR = -1;

/**
 * Named authors of a workbook's notes. Every comments part lists all of them, so ids are shared.
 * The empty author of notes without one goes last: LibreOffice drops an empty author, which would
 * shift every author after it.
 */
export function createNoteAuthors() {
  const ids = new Map<string, number>();
  return {
    id(author: string | undefined) {
      if (!author) return NO_AUTHOR;
      let id = ids.get(author);
      if (id === undefined) {
        id = ids.size;
        ids.set(author, id);
      }
      return id;
    },
    names() {
      return [...ids.keys()];
    },
    /** Marks the current authors, so the ones a failed stream batch added can be dropped. */
    checkpoint() {
      return ids.size;
    },
    rollback(size: number) {
      for (const [author, id] of ids) if (id >= size) ids.delete(author);
    },
  };
}

export type NoteAuthors = ReturnType<typeof createNoteAuthors>;

export function writeCommentsStart(authors: string[]) {
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<comments xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    xmlElement(
      "authors",
      undefined,
      [...authors, ""].map((author) => xmlElement("author", undefined, xmlEscape(author))),
    ) +
    "<commentList>"
  );
}

export const COMMENTS_END = "</commentList></comments>";

export function writeComment(note: WorksheetNote, authorCount: number) {
  return xmlElement(
    "comment",
    {
      ref: toCellRef(note.row, note.column),
      authorId: note.authorId === NO_AUTHOR ? authorCount : note.authorId,
    },
    xmlElement("text", undefined, textElement(note.text)),
  );
}

/** Blocks of 1,024 VML shape ids that one drawing owns. */
export interface VmlShapeBlocks {
  first: number;
  count: number;
}

/**
 * Hands each VML drawing its own blocks of 1,024 shape ids, enough for all its notes, so shapes of
 * different sheets never share an id.
 */
export function createVmlShapeBlocks() {
  let next = 1;
  return {
    allocate(noteCount: number): VmlShapeBlocks {
      const blocks = { first: next, count: Math.max(1, Math.ceil(noteCount / 1024)) };
      next += blocks.count;
      return blocks;
    },
  };
}

/** Start of the legacy VML drawing Excel needs to show notes. `idmap` lists its id blocks. */
export function writeVmlDrawingStart(blocks: VmlShapeBlocks) {
  const data = Array.from({ length: blocks.count }, (_, index) => blocks.first + index).join(",");
  return (
    '<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">' +
    `<o:shapelayout v:ext="edit"><o:idmap v:ext="edit" data="${data}"/></o:shapelayout>` +
    '<v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202" path="m,l,21600r21600,l21600,xe">' +
    '<v:stroke joinstyle="miter"/><v:path gradientshapeok="t" o:connecttype="rect"/></v:shapetype>'
  );
}

export const VML_DRAWING_END = "</xml>";

/** The hidden note box of one cell, anchored to its right as Excel places a new note. */
export function writeVmlNoteShape(shapeId: number, note: Pick<WorksheetNote, "row" | "column">) {
  const top = Math.max(note.row - 1, 0);
  const anchor = [note.column + 1, 15, top, 10, note.column + 3, 15, top + 4, 4].join(", ");
  return (
    `<v:shape id="_x0000_s${shapeId}" type="#_x0000_t202" style="position:absolute;margin-left:59.25pt;margin-top:1.5pt;width:108pt;height:59.25pt;z-index:${shapeId};visibility:hidden" fillcolor="#ffffe1" o:insetmode="auto">` +
    '<v:fill color2="#ffffe1"/><v:shadow on="t" color="black" obscured="t"/><v:path o:connecttype="none"/>' +
    '<v:textbox style="mso-direction-alt:auto"><div style="text-align:left"></div></v:textbox>' +
    '<x:ClientData ObjectType="Note"><x:MoveWithCells/><x:SizeWithCells/>' +
    `<x:Anchor>${anchor}</x:Anchor><x:AutoFill>False</x:AutoFill>` +
    `<x:Row>${note.row}</x:Row><x:Column>${note.column}</x:Column></x:ClientData></v:shape>`
  );
}

/** First shape id of a VML drawing: block k holds ids 1024·k+1 to 1024·(k+1). */
export function firstVmlShapeId(blocks: VmlShapeBlocks) {
  return blocks.first * 1024 + 1;
}

/** Both parts of a sheet's notes, written at once (buffered workbooks). */
export function writeNoteParts(notes: WorksheetNote[], authors: string[], blocks: VmlShapeBlocks) {
  let shapeId = firstVmlShapeId(blocks);
  return {
    commentsXml:
      writeCommentsStart(authors) +
      notes.map((note) => writeComment(note, authors.length)).join("") +
      COMMENTS_END,
    vmlXml:
      writeVmlDrawingStart(blocks) +
      notes.map((note) => writeVmlNoteShape(shapeId++, note)).join("") +
      VML_DRAWING_END,
  };
}

/** `<legacyDrawing>`, which points the sheet at its notes' VML drawing. */
export function writeWorksheetLegacyDrawing(hasNotes: boolean) {
  return hasNotes ? `<legacyDrawing r:id="${VML_DRAWING_REL_ID}"/>` : "";
}

export function writeNoteRelationships(noteIndex: number) {
  return [
    `<Relationship Id="${COMMENTS_REL_ID}" Type="${COMMENTS_RELATIONSHIP}" Target="../comments${noteIndex}.xml"/>`,
    `<Relationship Id="${VML_DRAWING_REL_ID}" Type="${VML_DRAWING_RELATIONSHIP}" Target="../drawings/vmlDrawing${noteIndex}.vml"/>`,
  ];
}
