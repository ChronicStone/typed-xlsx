import { serializeCell, serializeInlineStringCell, toCellRef } from "../ooxml/cells";
import type { SharedStringsCollector } from "../ooxml/shared-strings";
import { xmlDocument, xmlElement, xmlSelfClosing } from "../ooxml/xml";
import { getDefaultRowHeight } from "../planner/metrics";
import type { TextOverflowPolicy } from "../workbook/internal/limits";
import { toWorksheetCol } from "../workbook/internal/sheet-geometry";
import { quoteSheetName, type WorkbookDefinedName } from "../workbook/internal/sheet-setup";
import type { WorksheetDataValidation } from "./runtime";

/** Name of the hidden sheet that holds dropdown lists too long or too rich to write inline. */
export const LOOKUP_LIST_SHEET_NAME = "_lists";

type ListValues = ReadonlyArray<string | number>;

// Only numbers reach it; text is written inline, which `-1` would also do.
const noSharedStrings: SharedStringsCollector = {
  add: () => -1,
  bumpReference() {},
  count: () => 0,
  references: () => 0,
  values: () => [],
  checkpoint: () => ({ values: 0, references: 0, characters: 0 }),
  rollback: () => {},
};

/**
 * Dropdown lists that cannot be written inline (an item with a comma, or more than 255
 * characters in all) go to one very hidden sheet per workbook, one column per distinct list, and
 * each gets a hidden workbook name that the validation points at.
 */
export function createLookupListRegistry() {
  const lists: Array<{ name: string; values: ListValues }> = [];
  const byKey = new Map<string, string>();

  function reference(values: ListValues) {
    const key = JSON.stringify(values);
    const existing = byKey.get(key);
    if (existing) return existing;

    const name = `typedXlsxList${lists.length + 1}`;
    lists.push({ name, values });
    byKey.set(key, name);
    return name;
  }

  return {
    /** Points every validation with list values at its lookup range. Call before writing sheets. */
    resolve(validations: Iterable<WorksheetDataValidation>) {
      for (const validation of validations) {
        if (validation.lookupList) {
          validation.formula1 = reference(validation.lookupList);
        }
      }
    },
    hasLists() {
      return lists.length > 0;
    },
    definedNames(sheetName: string): WorkbookDefinedName[] {
      return lists.map((list, index) => {
        const column = toWorksheetCol(index);
        return {
          name: list.name,
          hidden: true,
          value: `${quoteSheetName(sheetName)}!$${column}$1:$${column}$${Math.max(list.values.length, 1)}`,
        };
      });
    },
    worksheetXml(textOverflow?: TextOverflowPolicy) {
      const height = Math.max(1, ...lists.map((list) => list.values.length));
      const rows: string[] = [];
      for (let rowIndex = 0; rowIndex < height; rowIndex += 1) {
        const cells = lists.flatMap((list, columnIndex) => {
          const value = list.values[rowIndex];
          if (value === undefined) return [];
          return [
            typeof value === "string"
              ? serializeInlineStringCell(
                  rowIndex,
                  columnIndex,
                  value,
                  undefined,
                  undefined,
                  textOverflow,
                )
              : serializeCell(rowIndex, columnIndex, value, noSharedStrings),
          ];
        });
        rows.push(xmlElement("row", { r: rowIndex + 1 }, cells));
      }

      return xmlDocument(
        "worksheet",
        {
          xmlns: "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
          "xmlns:r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
        },
        [
          xmlSelfClosing("dimension", {
            ref: `A1:${toCellRef(height - 1, Math.max(lists.length - 1, 0))}`,
          }),
          xmlElement("sheetViews", undefined, xmlSelfClosing("sheetView", { workbookViewId: 0 })),
          xmlSelfClosing("sheetFormatPr", { defaultRowHeight: getDefaultRowHeight() }),
          xmlElement("sheetData", undefined, rows),
        ],
      );
    },
  };
}

export type LookupListRegistry = ReturnType<typeof createLookupListRegistry>;
