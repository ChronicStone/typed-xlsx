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
import type { LayoutTableLike, PositionedTable } from "./layout";

/** Options both builders take in `.sheet(name, options)`. */
export interface SheetSetupInput extends SheetLayoutOptions, SheetViewOptions {
  protection?: SheetProtectionInput;
  visibility?: SheetVisibility;
  print?: SheetPrintOptions;
  /** Shows this sheet's tab before the tab of the sheet with this name. */
  before?: string;
}

export interface ResolvedSheetSetup {
  layout: SheetLayoutOptions;
  view: SheetViewOptions;
  protection?: ResolvedSheetProtectionOptions;
  state?: SheetVisibility;
  print?: SheetPrintOptions;
  before?: string;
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
    before,
    ...view
  } = options;
  if (before !== undefined && (typeof before !== "string" || before === sheetName)) {
    throw new Error(
      `Sheet '${sheetName}' has before: ${JSON.stringify(before)}. Give the name of another sheet of the workbook.`,
    );
  }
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
    ...(before !== undefined ? { before } : {}),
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
  const includeTitle = typeof repeat === "object" && repeat.includeTitle === true;
  const startRow = first.rowOffset + (includeTitle ? 0 : chrome.titleRowCount) + 1;
  const endRow = first.rowOffset + chrome.headerHeight;

  return {
    name: "_xlnm.Print_Titles",
    localSheetId: params.sheetIndex,
    value: `${quoteSheetName(params.worksheetName)}!$${startRow}:$${endRow}`,
  };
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
