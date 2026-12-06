import { assertFreezePane } from "./limits";
import type { SheetPrintOptions, SheetVisibility } from "../../print/types";
import { serializeHeaderFooterSections } from "../../ooxml/print";
import type {
  SheetLayoutOptions,
  SheetProtectionInput,
  SheetViewOptions,
  ResolvedSheetProtectionOptions,
} from "../types";
import { resolveSheetProtection } from "../types";
import { buildReportChrome } from "./report-chrome";
import { colorHex, toArgbColor } from "../../styles/color";
import type { LayoutTableLike, PositionedBlock, PositionedTable } from "./layout";

/** Options both builders take in `.sheet(name, options)`. */
export interface SheetSetupInput extends SheetLayoutOptions, SheetViewOptions {
  protection?: SheetProtectionInput;
  visibility?: SheetVisibility;
  print?: SheetPrintOptions;
  /** Shows this sheet's tab right before or after the tab of the sheet with this name. */
  place?: SheetPlaceInput;
}

/** `place` of a sheet: the sheet it sits next to, by name (or, in a stream, its handle). */
export type SheetPlaceInput =
  | { before: string | { readonly sheetName: string }; after?: never }
  | { after: string | { readonly sheetName: string }; before?: never };

/** A sheet's place, resolved: the side and the other sheet's name. */
export interface SheetPlace {
  side: "before" | "after";
  target: string;
}

export interface ResolvedSheetSetup {
  layout: SheetLayoutOptions;
  view: SheetViewOptions;
  protection?: ResolvedSheetProtectionOptions;
  state?: SheetVisibility;
  print?: SheetPrintOptions;
  place?: SheetPlace;
}

/** Reads `place` of a sheet: `{ before: name }` or `{ after: name }`, a name or a sheet handle. */
function resolveSheetPlace(sheetName: string, place: unknown): SheetPlace | undefined {
  if (place === undefined) return undefined;
  const sides =
    typeof place === "object" && place !== null
      ? (["before", "after"] as const).filter((side) => side in place)
      : [];
  const raw = sides.length === 1 ? (place as Record<string, unknown>)[sides[0]!] : undefined;
  const target =
    typeof raw === "string"
      ? raw
      : typeof raw === "object" &&
          raw !== null &&
          typeof (raw as { sheetName?: unknown }).sheetName === "string"
        ? (raw as { sheetName: string }).sheetName
        : undefined;
  if (sides.length !== 1 || target === undefined || target === sheetName) {
    throw new Error(
      `Sheet '${sheetName}' has place: ${JSON.stringify(place)}. Give { before: "Name" } or { after: "Name" } with the name of another sheet of the workbook.`,
    );
  }
  return { side: sides[0]!, target };
}

const EXCEL_MAX_HEADER_FOOTER_LENGTH = 255;

/** Splits `.sheet()` options into their parts and rejects values Excel cannot store. */
export function resolveSheetSetup(sheetName: string, options: SheetSetupInput = {}) {
  const {
    tablesPerRow,
    tableColumnGap,
    tableRowGap,
    protection,
    visibility,
    print,
    place: placeInput,
    ...view
  } = options;
  if ("before" in options) {
    throw new Error(
      `Sheet '${sheetName}' has before: ${JSON.stringify((options as { before?: unknown }).before)}. Write place: { before: "Name" } instead.`,
    );
  }
  const place = resolveSheetPlace(sheetName, placeInput);
  assertSheetView(sheetName, view);
  if (print) assertSheetPrint(sheetName, print);
  if (visibility !== undefined && !["visible", "hidden", "veryHidden"].includes(visibility)) {
    throw new Error(
      `Sheet '${sheetName}' has visibility '${String(visibility)}'. Use "visible", "hidden" or "veryHidden".`,
    );
  }

  return {
    layout: { tablesPerRow, tableColumnGap, tableRowGap },
    view,
    protection: resolveSheetProtection(protection),
    ...(visibility && visibility !== "visible" ? { state: visibility } : {}),
    ...(print ? { print } : {}),
    ...(place ? { place } : {}),
  } satisfies ResolvedSheetSetup;
}

function assertSheetView(sheetName: string, view: SheetViewOptions) {
  if (view.freezePane) assertFreezePane(sheetName, view.freezePane);
  if (view.zoom !== undefined && !isIntegerInRange(view.zoom, 10, 400)) {
    throw new Error(
      `Sheet '${sheetName}' has zoom ${String(view.zoom)}. Use a whole percentage from 10 to 400.`,
    );
  }
  if (view.tabColor !== undefined) {
    try {
      toArgbColor(colorHex(view.tabColor));
    } catch (error) {
      throw new Error(`Sheet '${sheetName}' has an invalid tabColor. ${(error as Error).message}`, {
        cause: error,
      });
    }
  }
}

function assertSheetPrint(sheetName: string, print: SheetPrintOptions) {
  if (print.scale !== undefined && print.fitTo !== undefined) {
    throw new Error(
      `Sheet '${sheetName}' sets both print.scale and print.fitTo. Excel uses one or the other: keep one.`,
    );
  }
  if (print.scale !== undefined && !isIntegerInRange(print.scale, 10, 400)) {
    throw new Error(
      `Sheet '${sheetName}' has print.scale ${String(print.scale)}. Use a whole percentage from 10 to 400.`,
    );
  }
  if (typeof print.fitTo === "object") {
    for (const side of ["width", "height"] as const) {
      const value = print.fitTo[side];
      if (value !== undefined && !isIntegerInRange(value, 0, 32767)) {
        throw new Error(
          `Sheet '${sheetName}' has print.fitTo.${side} ${String(value)}. Use a whole number of pages, or 0 to leave that side free.`,
        );
      }
    }
  }
  for (const [side, value] of Object.entries(print.margins ?? {})) {
    if (value !== undefined && (!Number.isFinite(value) || value < 0 || value > 49)) {
      throw new Error(
        `Sheet '${sheetName}' has print.margins.${side} ${String(value)}. Margins are in inches, from 0 to 49.`,
      );
    }
  }
  for (const part of ["header", "footer"] as const) {
    const text = serializeHeaderFooterSections(print[part]);
    if (text.length > EXCEL_MAX_HEADER_FOOTER_LENGTH) {
      throw new Error(
        `Sheet '${sheetName}' has a print ${part} of ${text.length} characters once written; Excel allows ${EXCEL_MAX_HEADER_FOOTER_LENGTH}. Shorten it.`,
      );
    }
  }
}

function isIntegerInRange(value: number, min: number, max: number) {
  return Number.isInteger(value) && value >= min && value <= max;
}

/** A workbook-level name, written in `<definedNames>`. */
export interface WorkbookDefinedName {
  name: string;
  value: string;
  /** Index of the sheet the name belongs to, for names scoped to one sheet. */
  localSheetId?: number;
  hidden?: boolean;
}

/** `'Sheet name'!` with quotes doubled, as Excel writes sheet names in formulas. */
export function quoteSheetName(name: string) {
  return `'${name.replaceAll("'", "''")}'`;
}

/**
 * `_xlnm.Print_Titles` for a sheet whose print options repeat header rows: the header rows of the
 * first table, with or without its title.
 */
export function buildPrintTitlesDefinedName(params: {
  sheetIndex: number;
  worksheetName: string;
  print?: SheetPrintOptions;
  positionedTables: PositionedTable<LayoutTableLike>[];
  positionedBlocks?: readonly PositionedBlock[];
}): WorkbookDefinedName | undefined {
  const repeat = params.print?.repeatHeaderRows;
  if (!repeat) return undefined;

  const first = params.positionedTables[0];
  if (!first) {
    throw new Error(
      `Sheet '${params.worksheetName}' sets print.repeatHeaderRows but has no table. Add a table, or remove the option.`,
    );
  }

  const chrome = first.table.excelTable
    ? { titleRowCount: 0, headerHeight: 1 }
    : buildReportChrome({
        columns: first.table.planner.columns.map((column) => ({
          groupPath: column.groupPath ?? [],
        })),
        title: first.table.title,
        render: first.table.render,
      });
  const includeBlocks = typeof repeat === "object" && repeat.includeBlocks === true;
  const includeTitle =
    includeBlocks || (typeof repeat === "object" && repeat.includeTitle === true);
  const blocksTop = includeBlocks
    ? blocksAboveTop(first.table.id ?? first.table.tableId, params.positionedBlocks ?? [])
    : undefined;
  const startRow =
    Math.min(first.rowOffset + (includeTitle ? 0 : chrome.titleRowCount), blocksTop ?? Infinity) +
    1;
  const endRow = first.rowOffset + chrome.headerHeight;

  return {
    name: "_xlnm.Print_Titles",
    localSheetId: params.sheetIndex,
    value: `${quoteSheetName(params.worksheetName)}!$${startRow}:$${endRow}`,
  };
}

/**
 * Top row of the blocks stacked above a table: placed `above` it, `above` one of them, or beside
 * one of them.
 */
function blocksAboveTop(tableId: string | undefined, blocks: readonly PositionedBlock[]) {
  if (tableId === undefined) return undefined;
  const chain = new Set([tableId]);
  let top: number | undefined;
  for (const positioned of blocks) {
    const place = positioned.block.place;
    if (!place || !chain.has(place.target)) continue;
    if (place.side === "below" || (place.target === tableId && place.side !== "above")) continue;
    chain.add(positioned.block.id);
    top = Math.min(top ?? Infinity, positioned.rowOffset);
  }
  return top;
}

/** Excel opens on the first visible sheet, so a workbook needs a sheet, and one of them visible. */
export function assertVisibleSheet(sheets: Array<{ name: string; state?: SheetVisibility }>) {
  if (sheets.length === 0) {
    throw new Error(
      "The workbook has no sheet, and Excel cannot open a workbook without one. Add a sheet with workbook.sheet(name) before writing it.",
    );
  }
  if (sheets.length > 0 && sheets.every((sheet) => sheet.state && sheet.state !== "visible")) {
    throw new Error(
      `Every sheet of the workbook is hidden (${sheets.map((sheet) => `'${sheet.name}'`).join(", ")}). At least one sheet must be visible: remove visibility from one of them.`,
    );
  }
}

/** Something placed on a sheet that print options can name: a table or a block. */
export interface PrintTarget {
  id: string;
  kind: "table" | "block";
  /** 0-based sheet row and column of the item's top-left cell. */
  rowOffset: number;
  columnOffset: number;
  width: number;
  height: number;
}

/** The tables and blocks of a laid-out sheet, as print options name them. */
export function printTargets<TTable extends LayoutTableLike>(
  positioned: readonly PositionedTable<TTable>[],
  idOf: (table: TTable) => string,
  blocks: readonly PositionedBlock[] = [],
): PrintTarget[] {
  const place = (entry: {
    rowOffset: number;
    columnOffset: number;
    width: number;
    height: number;
  }) => ({
    rowOffset: entry.rowOffset,
    columnOffset: entry.columnOffset,
    width: entry.width,
    height: entry.height,
  });
  return [
    ...positioned.map((entry) => ({
      id: idOf(entry.table),
      kind: "table" as const,
      ...place(entry),
    })),
    ...blocks.map((entry) => ({ id: entry.block.id, kind: "block" as const, ...place(entry) })),
  ];
}

/** Excel stores at most this many manual page breaks per direction on a sheet. */
export const EXCEL_MAX_PAGE_BREAKS = 1026;

function findPrintTarget(
  worksheetName: string,
  option: string,
  targets: readonly PrintTarget[],
  id: string,
) {
  const target = targets.find((candidate) => candidate.id === id);
  if (!target) {
    const list = (kind: PrintTarget["kind"]) =>
      targets
        .filter((candidate) => candidate.kind === kind)
        .map((candidate) => `'${candidate.id}'`)
        .join(", ") || "none";
    throw new Error(
      `Sheet '${worksheetName}' names '${id}' in ${option}, but the sheet has no table or block with that id. Tables: ${list("table")}. Blocks: ${list("block")}.`,
    );
  }
  return target;
}

/** `_xlnm.Print_Area`: one rectangle around the tables `print.area` names. */
export function buildPrintAreaDefinedName(params: {
  sheetIndex: number;
  worksheetName: string;
  print?: SheetPrintOptions;
  targets: readonly PrintTarget[];
}): WorkbookDefinedName | undefined {
  const ids = params.print?.area;
  if (!ids || ids.length === 0) return undefined;
  const targets = ids.map((id) =>
    findPrintTarget(params.worksheetName, "print.area", params.targets, id),
  );
  const startRow = Math.min(...targets.map((target) => target.rowOffset));
  const endRow = Math.max(...targets.map((target) => target.rowOffset + target.height - 1));
  const startColumn = Math.min(...targets.map((target) => target.columnOffset));
  const endColumn = Math.max(...targets.map((target) => target.columnOffset + target.width - 1));
  return {
    name: "_xlnm.Print_Area",
    localSheetId: params.sheetIndex,
    value: `${quoteSheetName(params.worksheetName)}!${absoluteCellRef(startRow, startColumn)}:${absoluteCellRef(endRow, endColumn)}`,
  };
}

function absoluteCellRef(row: number, column: number) {
  let name = "";
  for (let index = column + 1; index > 0; index = Math.floor((index - 1) / 26)) {
    name = String.fromCharCode(65 + ((index - 1) % 26)) + name;
  }
  return `$${name}$${row + 1}`;
}

/**
 * Rows that start a new printed page: below each table `print.pageBreaks.after` names, and before
 * the groups whose level sets `pageBreak`. Each is the 0-based row the new page starts at.
 */
export function resolvePrintRowBreaks(params: {
  worksheetName: string;
  print?: SheetPrintOptions;
  targets: readonly PrintTarget[];
  /** Rows the tables' own groups start pages at. */
  groupBreaks?: readonly number[];
}) {
  const rows = new Set<number>(params.groupBreaks ?? []);
  for (const id of params.print?.pageBreaks?.after ?? []) {
    const target = findPrintTarget(
      params.worksheetName,
      "print.pageBreaks.after",
      params.targets,
      id,
    );
    rows.add(target.rowOffset + target.height);
  }
  if (rows.size > EXCEL_MAX_PAGE_BREAKS) {
    throw new Error(
      `Sheet '${params.worksheetName}' has ${rows.size.toLocaleString("en-US")} manual page breaks; Excel keeps at most ${EXCEL_MAX_PAGE_BREAKS.toLocaleString("en-US")}. Use pageBreak on a level with fewer groups.`,
    );
  }
  return [...rows].filter((row) => row > 0).sort((left, right) => left - right);
}
