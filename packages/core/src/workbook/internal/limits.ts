/** Excel's hard limits, and the checks that turn a would-be corrupt file into a clear error. */
export const EXCEL_MAX_ROWS = 1_048_576;
export const EXCEL_MAX_COLUMNS = 16_384;
export const EXCEL_MAX_CELL_TEXT = 32_767;
export const EXCEL_MAX_COLUMN_WIDTH = 255;
export const EXCEL_MAX_LIST_FORMULA = 255;
export const EXCEL_MAX_VALIDATION_TITLE = 32;
export const EXCEL_MAX_VALIDATION_MESSAGE = 255;
export const EXCEL_MAX_TABLE_NAME = 255;

const formatCount = (value: number) => value.toLocaleString("en-US");

/** Distinct cell formats (`cellXfs`) a workbook may hold. Past it, Excel repairs the file. */
export const EXCEL_MAX_CELL_FORMATS = 65_490;

/** Thrown when a workbook needs more cell formats than Excel allows. */
export class CellFormatLimitError extends Error {
  constructor(readonly columnId?: string) {
    super(
      `${columnId ? `Column '${columnId}' needs` : "The workbook needs"} more than ${formatCount(EXCEL_MAX_CELL_FORMATS)} cell formats, Excel's limit per workbook. Each distinct mix of font, fill, border, number format and alignment is one format, so a style function that returns a new style for most rows (one fill colour per row, say) uses one per row. Return a few distinct styles instead, such as colour bands, or use conditionalStyle rules.`,
    );
    this.name = "CellFormatLimitError";
  }
}

export function assertRowCount(sheetName: string, rows: number) {
  if (rows > EXCEL_MAX_ROWS) {
    throw new Error(
      `Sheet '${sheetName}' would need ${formatCount(rows)} rows; Excel allows ${formatCount(EXCEL_MAX_ROWS)} per sheet. Split the rows across several sheets (see the streaming guide).`,
    );
  }
}

export function assertColumnCount(sheetName: string, columns: number) {
  if (columns > EXCEL_MAX_COLUMNS) {
    throw new Error(
      `Sheet '${sheetName}' would need ${formatCount(columns)} columns; Excel allows ${formatCount(EXCEL_MAX_COLUMNS)} per sheet. Select fewer columns or split them across several sheets.`,
    );
  }
}

/** Checks a laid-out sheet: the last physical row and column of every table, with its offsets. */
export function assertSheetFitsExcel(
  sheetName: string,
  positioned: ReadonlyArray<{
    rowOffset: number;
    columnOffset: number;
    width: number;
    height: number;
  }>,
) {
  let rows = 0;
  let columns = 0;
  for (const table of positioned) {
    rows = Math.max(rows, table.rowOffset + table.height);
    columns = Math.max(columns, table.columnOffset + table.width);
  }
  assertRowCount(sheetName, rows);
  assertColumnCount(sheetName, columns);
}

/** What the writer does with text longer than Excel's per-cell limit. */
export type TextOverflowPolicy = "error" | "truncate";

const ELLIPSIS = "\u2026";

/**
 * Returns the text a cell can hold. Text within the limit comes back untouched (the same string, so
 * the hot path costs one length comparison); longer text either throws or is cut, per the policy.
 */
export function fitCellText(
  ref: string,
  text: string,
  textOverflow: TextOverflowPolicy = "error",
): string {
  if (text.length <= EXCEL_MAX_CELL_TEXT) return text;
  if (textOverflow === "truncate") return clipCellText(text);
  throw new Error(
    `Cell ${ref} has ${formatCount(text.length)} characters; Excel allows ${formatCount(EXCEL_MAX_CELL_TEXT)} per cell. Shorten the text or split it across cells.`,
  );
}

/**
 * Cuts text over the limit to it, ending with an ellipsis and never leaving half a surrogate pair
 * before it. Text within the limit comes back untouched.
 */
export function clipCellText(text: string) {
  if (text.length <= EXCEL_MAX_CELL_TEXT) return text;
  let end = EXCEL_MAX_CELL_TEXT - ELLIPSIS.length;
  const last = text.charCodeAt(end - 1);
  // A high surrogate at the cut has lost its low half: drop it too.
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return text.slice(0, end) + ELLIPSIS;
}

/**
 * Whether a dropdown list can be written inline in the validation formula. Excel splits an inline
 * list at commas and caps it at 255 characters; other lists are written to a lookup sheet.
 */
export function fitsInlineList(values: ReadonlyArray<string | number>) {
  const items = values.map(String);
  return (
    !items.some((item) => item.includes(",")) && items.join(",").length <= EXCEL_MAX_LIST_FORMULA
  );
}

export function assertValidationMessageFits(
  columnId: string,
  kind: "Prompt" | "Error",
  message: { title?: string; message?: string } | undefined,
) {
  if (message?.title !== undefined && message.title.length > EXCEL_MAX_VALIDATION_TITLE) {
    throw new Error(
      `${kind} title on column '${columnId}' is ${message.title.length} characters long; Excel allows ${EXCEL_MAX_VALIDATION_TITLE}. Shorten the title.`,
    );
  }
  if (message?.message !== undefined && message.message.length > EXCEL_MAX_VALIDATION_MESSAGE) {
    throw new Error(
      `${kind} message on column '${columnId}' is ${message.message.length} characters long; Excel allows ${EXCEL_MAX_VALIDATION_MESSAGE}. Shorten the message.`,
    );
  }
}

export function assertUniqueColumnIds(
  tableId: string,
  columns: ReadonlyArray<{ id: string; dynamicPath?: string[] }>,
) {
  const seen = new Map<string, { dynamicPath?: string[] }>();
  for (const column of columns) {
    const first = seen.get(column.id);
    if (!first) {
      seen.set(column.id, column);
      continue;
    }

    const block = [column, first]
      .map((candidate) => candidate.dynamicPath?.[candidate.dynamicPath.length - 1])
      .find((candidate) => candidate !== undefined);
    throw new Error(
      `Column id '${column.id}' is used twice in table '${tableId}'${
        block !== undefined ? ` (one comes from dynamic block '${block}')` : ""
      }. Give one of them a different id.`,
    );
  }
}

export function createExcelTableNameRegistry() {
  const sheetsByName = new Map<string, { name: string; sheetName: string }>();

  return {
    claim(name: string, sheetName: string) {
      const key = name.toLowerCase();
      const existing = sheetsByName.get(key);
      if (existing) {
        throw new Error(
          `Two Excel tables are named '${existing.name}' and '${name}' (sheets '${existing.sheetName}' and '${sheetName}'), and Excel table names must be unique ignoring case. Give one of them a different name or id.`,
        );
      }
      sheetsByName.set(key, { name, sheetName });
    },
  };
}

/** Characters in one formula, without its `=`. */
export const EXCEL_MAX_FORMULA_LENGTH = 8_192;
/** Characters in one text value inside a formula (`"…"`), and in the link location `HYPERLINK()` reads. */
export const EXCEL_MAX_FORMULA_STRING = 255;
/** Characters in a data validation formula. */
export const EXCEL_MAX_VALIDATION_FORMULA = 255;
/** Characters in a number format code. */
export const EXCEL_MAX_NUMBER_FORMAT = 255;
/** Characters in a font name. */
export const EXCEL_MAX_FONT_NAME = 31;
/** Characters in the URL or location of a worksheet hyperlink; a longer one throws. */
export const EXCEL_MAX_HYPERLINK = 2_079;

/** Throws when a formula is longer than Excel reads. Cheap: called for every formula written. */
export function assertFormulaFits(formula: string) {
  if (formula.length <= EXCEL_MAX_FORMULA_LENGTH) return;
  throw new Error(
    `A formula has ${formatCount(formula.length)} characters; Excel allows ${formatCount(EXCEL_MAX_FORMULA_LENGTH)}. It starts: ${formula.slice(0, 80)}… Shorten its text values, or compute the value in TypeScript.`,
  );
}

/**
 * A formula text value, quotes doubled. Text longer than Excel's 255 characters per value is
 * split into parts joined with `&`, in parentheses so it stays one operand.
 */
export function formulaTextValue(text: string) {
  let parts = 0;
  let part = "";
  let length = 0;
  let out = "";
  for (const char of text) {
    // A doubled quote takes two characters of the value.
    const size = char === '"' ? 2 : char.length;
    if (length + size > EXCEL_MAX_FORMULA_STRING) {
      out += `${parts > 0 ? "&" : ""}"${part}"`;
      parts += 1;
      part = "";
      length = 0;
    }
    part += char === '"' ? '""' : char;
    length += size;
  }
  if (parts === 0) return `"${part}"`;
  return `(${out}&"${part}")`;
}

const isIntegerIn = (value: unknown, min: number, max: number) =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;

/** Rejects style values Excel cannot read. Runs once per distinct style. */
export function assertCellStyleFits(style: {
  font?: { name?: string; size?: number };
  alignment?: { textRotation?: number; indent?: number };
  numFmt?: string;
}) {
  const { font, alignment, numFmt } = style;
  if (
    font?.size !== undefined &&
    !(Number.isFinite(font.size) && font.size >= 1 && font.size <= 409)
  ) {
    throw new Error(`A style has font size ${String(font.size)}. Excel takes 1 to 409 points.`);
  }
  if (font?.name !== undefined && font.name.length > EXCEL_MAX_FONT_NAME) {
    throw new Error(
      `A style has the font name '${font.name}' (${font.name.length} characters). Excel allows ${EXCEL_MAX_FONT_NAME}.`,
    );
  }
  if (
    alignment?.textRotation !== undefined &&
    !isIntegerIn(alignment.textRotation, 0, 180) &&
    alignment.textRotation !== 255
  ) {
    throw new Error(
      `A style has textRotation ${String(alignment.textRotation)}. Use a whole number of degrees from 0 to 90, 91 to 180 for -1 to -90 degrees, or 255 for vertical text.`,
    );
  }
  if (alignment?.indent !== undefined && !isIntegerIn(alignment.indent, 0, 250)) {
    throw new Error(
      `A style has indent ${String(alignment.indent)}. Excel takes a whole number from 0 to 250.`,
    );
  }
  if (numFmt !== undefined && numFmt.length > EXCEL_MAX_NUMBER_FORMAT) {
    throw new Error(
      `A number format has ${formatCount(numFmt.length)} characters; Excel allows ${EXCEL_MAX_NUMBER_FORMAT}. It starts: ${numFmt.slice(0, 40)}…`,
    );
  }
}

/** Rejects a column width option that is not a finite, non-negative number. */
export function assertColumnWidths(
  columnId: string,
  column: { width?: unknown; minWidth?: unknown; maxWidth?: unknown },
) {
  for (const key of ["width", "minWidth", "maxWidth"] as const) {
    const value = column[key];
    if (value === undefined) continue;
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
      throw new Error(
        `Column '${columnId}' has ${key} ${String(value)}. Use a number of characters from 0 to ${EXCEL_MAX_COLUMN_WIDTH}.`,
      );
    }
  }
}

/** Rejects a frozen pane outside the sheet. */
export function assertFreezePane(sheetName: string, pane: { rows?: unknown; columns?: unknown }) {
  if (
    pane.rows !== undefined &&
    pane.rows !== "header" &&
    !isIntegerIn(pane.rows, 0, EXCEL_MAX_ROWS - 1)
  ) {
    throw new Error(
      `Sheet '${sheetName}' freezes ${String(pane.rows)} rows. Use "header" or a whole number from 0 to ${formatCount(EXCEL_MAX_ROWS - 1)}.`,
    );
  }
  if (pane.columns !== undefined && !isIntegerIn(pane.columns, 0, EXCEL_MAX_COLUMNS - 1)) {
    throw new Error(
      `Sheet '${sheetName}' freezes ${String(pane.columns)} columns. Use a whole number from 0 to ${formatCount(EXCEL_MAX_COLUMNS - 1)}.`,
    );
  }
}
