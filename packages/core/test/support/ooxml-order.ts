import { DOMParser } from "@xmldom/xmldom";
import { expect } from "vite-plus/test";
import type { WorkbookStream } from "../../src";

// Excel refuses a worksheet whose children are out of this order.
const WORKSHEET_CHILD_ORDER = [
  "sheetPr",
  "dimension",
  "sheetViews",
  "sheetFormatPr",
  "cols",
  "sheetData",
  "sheetProtection",
  "autoFilter",
  "mergeCells",
  "conditionalFormatting",
  "dataValidations",
  "hyperlinks",
  "printOptions",
  "pageMargins",
  "pageSetup",
  "headerFooter",
  "rowBreaks",
  "colBreaks",
  "ignoredErrors",
  "drawing",
  "legacyDrawing",
  "tableParts",
  "extLst",
];

const WORKBOOK_CHILD_ORDER = [
  "workbookPr",
  "workbookProtection",
  "bookViews",
  "sheets",
  "definedNames",
  "calcPr",
  "pivotCaches",
];

function childNames(xml: string) {
  const root = new DOMParser().parseFromString(xml, "application/xml").documentElement!;
  const names: string[] = [];
  for (let node = root.firstChild; node; node = node.nextSibling) {
    if (node.nodeType === 1) names.push((node as unknown as { localName: string }).localName);
  }
  return names;
}

function expectChildOrder(xml: string, order: string[]) {
  const names = childNames(xml);
  const positions = names.map((name) => order.indexOf(name));
  expect(
    positions.every((position) => position >= 0),
    names.join(","),
  ).toBe(true);
  expect(
    positions.every((position, index) => index === 0 || positions[index - 1]! <= position),
    names.join(","),
  ).toBe(true);
}

// CT_Dxf in ECMA-376: a differential (conditional) style lists its parts in this order.
const DXF_CHILD_ORDER = ["font", "numFmt", "fill", "alignment", "protection", "border", "extLst"];

/** Checks the children of every `<dxf>` in styles.xml; returns how many were checked. */
export function expectDxfChildOrder(stylesXml: string) {
  const dxfs = [...stylesXml.matchAll(/<dxf>.*?<\/dxf>/g)].map((match) => match[0]);
  for (const dxf of dxfs) expectChildOrder(dxf, DXF_CHILD_ORDER);
  return dxfs.length;
}

export function expectWorksheetChildOrder(xml: string) {
  expectChildOrder(xml, WORKSHEET_CHILD_ORDER);
}

export function expectWorkbookChildOrder(xml: string) {
  expectChildOrder(xml, WORKBOOK_CHILD_ORDER);
}

export async function streamWorkbookBytes(workbook: WorkbookStream) {
  const reader = workbook.toReadableStream().getReader();
  const chunks: Uint8Array[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}
