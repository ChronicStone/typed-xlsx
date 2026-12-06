/**
 * Reads how a worksheet is shown, for the docs previews: its tab color, whether the tab is hidden,
 * and the sheet view's gridlines, zoom and direction. Kept apart from preview-model so the cell
 * model stays untouched.
 */
import type { Element as XmlElement } from "@xmldom/xmldom";
import type { PreviewSheetView } from "../src/_shared/preview-types";

const first = (el: XmlElement | null | undefined, tag: string) =>
  el ? ((el.getElementsByTagName(tag)[0] as XmlElement | undefined) ?? null) : null;
const attr = (el: XmlElement | null | undefined, name: string) => el?.getAttribute(name) ?? null;

/** `doc` is the worksheet root, `sheetEl` its `<sheet>` element in workbook.xml. */
export function readSheetView(
  doc: XmlElement,
  sheetEl: XmlElement | null | undefined,
): { view?: PreviewSheetView } {
  const view: PreviewSheetView = {};
  const rgb = attr(first(first(doc, "sheetPr"), "tabColor"), "rgb");
  if (rgb) view.tabColor = `#${rgb.slice(-6)}`;
  const state = attr(sheetEl, "state");
  if (state === "hidden" || state === "veryHidden") view.hidden = state;
  const sv = first(doc, "sheetView");
  if (attr(sv, "showGridLines") === "0") view.noGrid = 1;
  if (attr(sv, "rightToLeft") === "1") view.rtl = 1;
  const zoom = Number(attr(sv, "zoomScale") ?? 100);
  if (zoom !== 100) view.zoom = zoom;
  return Object.keys(view).length ? { view } : {};
}
