import { clampRowHeight, getDefaultRowHeight } from "../planner/metrics";
import { assertRelativeRefsResolved } from "./relative-refs";
import type { WorksheetConditionalFormattingBlock } from "../styles/conditional-runtime";
import { dataBarId, writeDataBarExtension, writeVisualFormatRule } from "../styles/visual-formats";
import type { StylesCollector } from "../styles/collector";
import type { WorksheetDataValidation } from "../validation/runtime";
import type {
  FreezePane,
  ResolvedSheetProtectionOptions,
  SheetViewOptions,
} from "../workbook/types";
import type { WorksheetHyperlink } from "../workbook/types";
import { hashExcelProtectionPassword } from "./protection";
import { toCellRef, toColumnLetters } from "./cells";
import { EXCEL_MAX_COLUMN_WIDTH } from "../workbook/internal/limits";
import { formulaText, xmlElement, xmlSelfClosing, xstring } from "./xml";

export interface WorksheetColumnDefinition {
  index: number;
  width: number;
  hidden?: boolean;
}

export interface WorksheetMergeRange {
  startRow: number;
  endRow: number;
  startCol: number;
  endCol: number;
}

export interface WorksheetAutoFilterRange {
  startRow: number;
  endRow: number;
  startCol: number;
  endCol: number;
}

export function writeWorksheetViews(view?: SheetViewOptions) {
  const attributes: Record<string, number> = {
    workbookViewId: 0,
  };

  if (view?.showGridLines === false) {
    attributes.showGridLines = 0;
  }

  if (view?.rightToLeft) {
    attributes.rightToLeft = 1;
  }

  if (view?.zoom !== undefined) {
    attributes.zoomScale = view.zoom;
    attributes.zoomScaleNormal = view.zoom;
  }

  const children: string[] = [];

  if (view?.freezePane) {
    children.push(...writeFreezePane(view.freezePane));
  }

  return xmlElement(
    "sheetViews",
    undefined,
    children.length > 0
      ? xmlElement("sheetView", attributes, children)
      : xmlSelfClosing("sheetView", attributes),
  );
}

/** Outline of one worksheet row: its group level, and whether it is hidden or collapsed. */
export interface WorksheetRowOutline {
  level: number;
  hidden?: boolean;
  collapsed?: boolean;
}

/** Sub-row groups of a table: the rows after a record's first row form a group under it. */
export interface SubRowGroups {
  collapsed: boolean;
}

export function resolveSubRowGroups(
  input: boolean | { collapsed?: boolean } | undefined,
): SubRowGroups | undefined {
  if (!input) return undefined;
  return { collapsed: input === true ? false : input.collapsed === true };
}

/** The outline of one physical row of a record that spans `height` rows. */
export function resolveSubRowOutline(
  groups: SubRowGroups | undefined,
  subRowIndex: number,
  height: number,
): WorksheetRowOutline | undefined {
  if (!groups || height <= 1) return undefined;
  if (subRowIndex === 0) return groups.collapsed ? { level: 0, collapsed: true } : undefined;
  return { level: 1, hidden: groups.collapsed || undefined };
}

export function worksheetRowOutlineAttributes(outline: WorksheetRowOutline | undefined) {
  if (!outline) return {};
  return {
    hidden: outline.hidden ? 1 : undefined,
    outlineLevel: outline.level > 0 ? outline.level : undefined,
    collapsed: outline.collapsed ? 1 : undefined,
  };
}

/** Reads the outline back from a written `<row ...>` start tag. */
export function parseWorksheetRowOutline(startTag: string): WorksheetRowOutline | undefined {
  if (!startTag.includes("outlineLevel=") && !startTag.includes("collapsed=")) return undefined;
  const level = Number(/\boutlineLevel="(\d+)"/.exec(startTag)?.[1] ?? 0);
  return {
    level,
    hidden: /\bhidden="(1|true)"/.test(startTag) || undefined,
    collapsed: /\bcollapsed="(1|true)"/.test(startTag) || undefined,
  };
}

export function createWorksheetRowNode(
  rowIndex: number,
  cells: string[],
  rowHeight?: number,
  outline?: WorksheetRowOutline,
) {
  const defaultRowHeight = getDefaultRowHeight();
  const resolvedRowHeight = clampRowHeight(rowHeight ?? defaultRowHeight);

  return writeWorksheetRow(rowIndex + 1, resolvedRowHeight, cells.join(""), outline);
}

/**
 * A `<row>` of custom height around its cells' XML. Written as text, as it runs once per row: the
 * attributes and their order are those of `worksheetRowOutlineAttributes`.
 */
export function writeWorksheetRow(
  rowNumber: number,
  height: number,
  cells: string,
  outline?: WorksheetRowOutline,
) {
  let attributes = `r="${rowNumber}" ht="${height}" customHeight="1"`;
  if (outline) {
    if (outline.hidden) attributes += ' hidden="1"';
    if (outline.level > 0) attributes += ` outlineLevel="${outline.level}"`;
    if (outline.collapsed) attributes += ' collapsed="1"';
  }
  return `<row ${attributes}>${cells}</row>`;
}

/** `<sheetFormatPr>`, with the deepest row outline level when the sheet groups rows. */
export function writeWorksheetFormatProperties(outlineLevelRow = 0) {
  return xmlSelfClosing("sheetFormatPr", {
    defaultRowHeight: getDefaultRowHeight(),
    outlineLevelRow: outlineLevelRow > 0 ? outlineLevelRow : undefined,
  });
}

/** Characters added to every measured column width when it is written. */
export const COLUMN_WIDTH_PADDING = 5;

export function writeWorksheetColumns(columns: WorksheetColumnDefinition[]) {
  if (columns.length === 0) return "";

  return xmlElement(
    "cols",
    undefined,
    columns.map((column) =>
      xmlSelfClosing("col", {
        min: column.index + 1,
        max: column.index + 1,
        width: Math.min(Math.max(column.width + COLUMN_WIDTH_PADDING, 1), EXCEL_MAX_COLUMN_WIDTH),
        customWidth: 1,
        hidden: column.hidden ? 1 : undefined,
      }),
    ),
  );
}

export function writeWorksheetMerges(merges: WorksheetMergeRange[]) {
  if (merges.length === 0) return "";

  let out = `<mergeCells count="${merges.length}">`;
  for (let i = 0; i < merges.length; i += 1) {
    const merge = merges[i]!;
    out += `<mergeCell ref="${toColumnLetters(merge.startCol)}${merge.startRow + 1}:${toColumnLetters(merge.endCol)}${merge.endRow + 1}"/>`;
  }
  return `${out}</mergeCells>`;
}

export function writeWorksheetAutoFilter(range?: WorksheetAutoFilterRange) {
  if (!range) return "";

  return xmlSelfClosing("autoFilter", {
    ref: `${toCellRef(range.startRow, range.startCol)}:${toCellRef(range.endRow, range.endCol)}`,
  });
}

export function writeWorksheetConditionalFormatting(
  blocks: WorksheetConditionalFormattingBlock[],
  styles: StylesCollector,
  /** Names the sheet's data bars; see `writeWorksheetConditionalFormattingExtension`. */
  sheetName = "",
) {
  if (blocks.length === 0) return "";

  let priority = 1;
  let dataBarIndex = 0;

  return blocks
    .map((block) => {
      const children = [
        ...block.rules.map((rule) => {
          assertRelativeRefsResolved(rule.formula);
          const dxfId = styles.addDifferentialStyle(rule.style);

          return xmlElement(
            "cfRule",
            {
              type: "expression",
              dxfId,
              priority: priority++,
            },
            xmlElement("formula", undefined, formulaText(rule.formula)),
          );
        }),
        // An icon set only Excel 2010 has takes its priority here and is written in the extension.
        ...(block.visuals ?? []).map((format) =>
          writeVisualFormatRule(
            format,
            priority++,
            format.kind === "dataBar" ? dataBarId(sheetName, dataBarIndex++) : undefined,
          ),
        ),
      ].filter((child) => child !== "");
      return children.length > 0
        ? xmlElement("conditionalFormatting", { sqref: block.ref }, children)
        : "";
    })
    .join("");
}

/**
 * The worksheet `ext` holding the Excel 2010 form of the sheet's data bars, and the icon sets only
 * Excel 2010 has, numbered as `writeWorksheetConditionalFormatting` numbers them. Empty when the
 * sheet has none.
 */
export function writeWorksheetConditionalFormattingExtension(
  blocks: WorksheetConditionalFormattingBlock[],
  sheetName = "",
) {
  let priority = 1;
  let dataBarIndex = 0;
  let iconSetIndex = 0;
  const dataBars: Parameters<typeof writeDataBarExtension>[0] = [];
  const iconSets: NonNullable<Parameters<typeof writeDataBarExtension>[1]> = [];
  for (const block of blocks) {
    priority += block.rules.length;
    for (const format of block.visuals ?? []) {
      const formatPriority = priority++;
      if (format.kind === "dataBar") {
        dataBars.push({ guid: dataBarId(sheetName, dataBarIndex++), sqref: block.ref, format });
      } else if (format.kind === "iconSet" && format.x14) {
        iconSets.push({
          guid: dataBarId(sheetName, iconSetIndex++, "1C05E751"),
          sqref: block.ref,
          priority: formatPriority,
          format,
        });
      }
    }
  }
  return writeDataBarExtension(dataBars, iconSets);
}

export function writeWorksheetDataValidations(validations: WorksheetDataValidation[]) {
  if (validations.length === 0) return "";

  return xmlElement(
    "dataValidations",
    { count: validations.length },
    validations.map((validation) => {
      assertRelativeRefsResolved(validation.formula1);
      assertRelativeRefsResolved(validation.formula2);
      return xmlElement(
        "dataValidation",
        {
          sqref: validation.ref,
          type: validation.type,
          operator: validation.operator,
          allowBlank: validation.allowBlank ? 1 : undefined,
          showDropDown:
            validation.showDropDown === undefined ? undefined : validation.showDropDown ? 0 : 1,
          showInputMessage: validation.prompt ? 1 : undefined,
          promptTitle: validation.prompt?.title,
          prompt: validation.prompt?.message,
          showErrorMessage: 1,
          errorTitle: validation.error?.title,
          error: validation.error?.message || undefined,
          errorStyle: validation.errorStyle ?? "stop",
        },
        [
          validation.formula1
            ? xmlElement("formula1", undefined, formulaText(validation.formula1))
            : "",
          validation.formula2
            ? xmlElement("formula2", undefined, formulaText(validation.formula2))
            : "",
        ],
      );
    }),
  );
}

/**
 * A `sheetProtection` attribute set to 1 locks the action and 0 allows it. Actions such as
 * `sort` are locked when the attribute is absent, so allowing one must write 0.
 */
function protectionFlag(value: boolean | undefined) {
  return value === undefined ? undefined : value ? 1 : 0;
}

export function writeWorksheetProtection(protection?: ResolvedSheetProtectionOptions) {
  if (!protection) return "";

  return xmlSelfClosing("sheetProtection", {
    sheet: protectionFlag(protection.sheet),
    password: protection.password ? hashExcelProtectionPassword(protection.password) : undefined,
    objects: protectionFlag(protection.objects),
    scenarios: protectionFlag(protection.scenarios),
    formatCells: protectionFlag(protection.formatCells),
    formatColumns: protectionFlag(protection.formatColumns),
    formatRows: protectionFlag(protection.formatRows),
    insertColumns: protectionFlag(protection.insertColumns),
    insertRows: protectionFlag(protection.insertRows),
    insertHyperlinks: protectionFlag(protection.insertHyperlinks),
    deleteColumns: protectionFlag(protection.deleteColumns),
    deleteRows: protectionFlag(protection.deleteRows),
    selectLockedCells: protectionFlag(protection.selectLockedCells),
    sort: protectionFlag(protection.sort),
    autoFilter: protectionFlag(protection.autoFilter),
    pivotTables: protectionFlag(protection.pivotTables),
    selectUnlockedCells: protectionFlag(protection.selectUnlockedCells),
  });
}

export function writeWorksheetHyperlinks(
  hyperlinks: Array<WorksheetHyperlink & { relId?: string }>,
) {
  if (hyperlinks.length === 0) return "";

  return xmlElement(
    "hyperlinks",
    undefined,
    hyperlinks.map((hyperlink) =>
      xmlSelfClosing("hyperlink", {
        ref: hyperlink.ref,
        location: hyperlink.target.startsWith("#") ? xstring(hyperlink.target.slice(1)) : undefined,
        tooltip: hyperlink.tooltip,
        display: undefined,
        "r:id": hyperlink.relId,
      }),
    ),
  );
}

export function partitionWorksheetHyperlinks(hyperlinks: WorksheetHyperlink[]) {
  const externals: Array<WorksheetHyperlink & { relId: string }> = [];
  const internals: Array<WorksheetHyperlink & { relId?: string }> = [];
  let relIndex = 0;

  for (const hyperlink of hyperlinks) {
    if (hyperlink.target.startsWith("#")) {
      internals.push(hyperlink);
      continue;
    }

    relIndex += 1;
    externals.push({ ...hyperlink, relId: `rIdHyperlink${relIndex}` });
  }

  return {
    worksheetHyperlinks: [...internals, ...externals],
    externalRelationships: externals,
  };
}

function writeFreezePane(freezePane: FreezePane) {
  // "header" is resolved against the sheet's tables before this point.
  const rows = typeof freezePane.rows === "number" ? freezePane.rows : 0;
  const columns = freezePane.columns ?? 0;
  const topLeftCell = `${toWorksheetCol(columns)}${rows + 1}`;
  const activePane =
    rows > 0 && columns > 0 ? "bottomRight" : columns > 0 ? "topRight" : "bottomLeft";

  const children = [
    xmlSelfClosing("pane", {
      xSplit: columns || undefined,
      ySplit: rows || undefined,
      topLeftCell,
      state: "frozen",
      activePane,
    }),
  ];

  if (rows > 0 && columns > 0) {
    children.push(
      xmlSelfClosing("selection", { pane: "topRight" }),
      xmlSelfClosing("selection", { pane: "bottomLeft" }),
      xmlSelfClosing("selection", {
        pane: "bottomRight",
        activeCell: topLeftCell,
        sqref: topLeftCell,
      }),
    );
    return children;
  }

  children.push(
    xmlSelfClosing("selection", {
      pane: activePane,
      activeCell: topLeftCell,
      sqref: topLeftCell,
    }),
  );

  return children;
}

function toWorksheetCol(column: number) {
  if (column <= 0) return "A";

  let result = "";
  let current = column;

  do {
    result = String.fromCharCode(65 + (current % 26)) + result;
    current = Math.floor(current / 26) - 1;
  } while (current >= 0);

  return result;
}
