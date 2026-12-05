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
