import {
  PAPER_SIZE_CODES,
  type HeaderFooterSections,
  type HeaderFooterText,
  type SheetPrintOptions,
} from "../print/types";
import type { ColorStyle } from "../styles/types";
import { colorHex, toArgbColor } from "../styles/color";
import { xmlElement, xmlEscape, xmlSelfClosing, xstring } from "./xml";

const DEFAULT_MARGINS = {
  left: 0.7,
  right: 0.7,
  top: 0.75,
  bottom: 0.75,
  header: 0.3,
  footer: 0.3,
};

/** `<sheetPr>`: its children must keep this order (tabColor, outlinePr, pageSetUpPr). */
export function writeWorksheetProperties(params: {
  tabColor?: ColorStyle;
  print?: SheetPrintOptions;
  outline?: { summaryBelow: boolean };
}) {
  const fitToPage = params.print?.fitTo !== undefined;
  if (!params.tabColor && !fitToPage && !params.outline) return "";

  return xmlElement("sheetPr", undefined, [
    params.tabColor
      ? xmlSelfClosing("tabColor", { rgb: toArgbColor(colorHex(params.tabColor)) })
      : "",
    params.outline
      ? xmlSelfClosing("outlinePr", { summaryBelow: params.outline.summaryBelow ? 1 : 0 })
      : "",
    fitToPage ? xmlSelfClosing("pageSetUpPr", { fitToPage: 1 }) : "",
  ]);
}

/** `<printOptions>`, `<pageMargins>`, `<pageSetup>` and `<headerFooter>`, in worksheet order. */
export function writeWorksheetPrintSetup(print?: SheetPrintOptions) {
  if (!print) return "";

  const printOptions =
    print.gridLines || print.headings || print.center?.horizontal || print.center?.vertical
      ? xmlSelfClosing("printOptions", {
          horizontalCentered: print.center?.horizontal ? 1 : undefined,
          verticalCentered: print.center?.vertical ? 1 : undefined,
          headings: print.headings ? 1 : undefined,
          gridLines: print.gridLines ? 1 : undefined,
        })
      : "";
  const pageMargins = print.margins
    ? xmlSelfClosing("pageMargins", { ...DEFAULT_MARGINS, ...definedOnly(print.margins) })
    : "";
  const fit = resolveFitTo(print.fitTo);
  const pageSetupAttributes = {
    paperSize: print.paperSize ? PAPER_SIZE_CODES[print.paperSize] : undefined,
    scale: print.scale,
    fitToWidth: fit?.width,
    fitToHeight: fit?.height,
    orientation: print.orientation,
  };
  const pageSetup = Object.values(pageSetupAttributes).some((value) => value !== undefined)
    ? xmlSelfClosing("pageSetup", pageSetupAttributes)
    : "";
  const oddHeader = serializeHeaderFooterSections(print.header);
  const oddFooter = serializeHeaderFooterSections(print.footer);
  const headerFooter =
    oddHeader || oddFooter
      ? xmlElement("headerFooter", undefined, [
          oddHeader ? xmlElement("oddHeader", undefined, xmlEscape(xstring(oddHeader))) : "",
          oddFooter ? xmlElement("oddFooter", undefined, xmlEscape(xstring(oddFooter))) : "",
        ])
      : "";

  return printOptions + pageMargins + pageSetup + headerFooter;
}

/** `<rowBreaks>`: manual page breaks before each of `rows` (0-based). */
export function writeWorksheetRowBreaks(rows: readonly number[]) {
  if (rows.length === 0) return "";
  return xmlElement(
    "rowBreaks",
    { count: rows.length, manualBreakCount: rows.length },
    rows.map((row) => xmlSelfClosing("brk", { id: row, max: 16383, man: 1 })),
  );
}

export function resolveFitTo(fitTo: SheetPrintOptions["fitTo"]) {
  if (fitTo === undefined) return undefined;
  if (fitTo === "width") return { width: 1, height: 0 };
  if (fitTo === "page") return { width: 1, height: 1 };
  return { width: fitTo.width ?? 1, height: fitTo.height ?? 1 };
}

/** The header or footer string Excel reads: `&L…&C…&R…`, with a literal `&` written as `&&`. */
export function serializeHeaderFooterSections(sections?: HeaderFooterSections) {
  if (!sections) return "";
  const parts: string[] = [];
  const left = serializeHeaderFooterText(sections.left);
  const center = serializeHeaderFooterText(sections.center);
  const right = serializeHeaderFooterText(sections.right);
  if (left) parts.push(`&L${left}`);
  if (center) parts.push(`&C${center}`);
  if (right) parts.push(`&R${right}`);
  return parts.join("");
}

function serializeHeaderFooterText(text: HeaderFooterText | undefined) {
  if (text === undefined) return "";
  const items = typeof text === "string" ? [text] : text;
  return items
    .map((item) => (typeof item === "string" ? item.replaceAll("&", "&&") : item.code))
    .join("");
}

function definedOnly<T extends object>(value: T) {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined));
}
