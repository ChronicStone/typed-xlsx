import { colorHex, toArgbColor } from "./color";
import type {
  BorderSideStyle,
  BorderStyle,
  CellStyle,
  ColorStyle,
  FillStyle,
  FontStyle,
} from "./types";
import { getCellControl } from "./internal";
import { xmlDocument, xmlElement, xmlSelfClosing } from "../ooxml/xml";
import {
  assertCellStyleFits,
  CellFormatLimitError,
  EXCEL_MAX_CELL_FORMATS,
} from "../workbook/internal/limits";

interface FontEntry {
  key: string;
  value: FontStyle;
}

interface FillEntry {
  key: string;
  value: FillStyle;
}

interface BorderEntry {
  key: string;
  value: BorderStyle;
}

interface XfEntry {
  key: string;
  numFmt: string;
  fontId: number;
  fillId: number;
  borderId: number;
  style: CellStyle;
}

interface DxfEntry {
  key: string;
  style: DifferentialStyle;
}

/** Border of an area of a table style: its edges, and the lines between its cells. */
export interface AreaBorderStyle extends BorderStyle {
  vertical?: BorderSideStyle;
  horizontal?: BorderSideStyle;
}

/** A differential style. Areas of table styles also draw lines between their cells. */
export type DifferentialStyle = Omit<CellStyle, "border"> & { border?: AreaBorderStyle };

/** Element of a pivot table style, such as its header row or its grand total row. */
export type PivotStyleElementType =
  | "wholeTable"
  | "headerRow"
  | "totalRow"
  | "lastColumn"
  | "firstRowStripe"
  | "firstColumnStripe"
  | "firstRowSubheading"
  | "secondRowSubheading"
  | "thirdRowSubheading"
  | "pageFieldLabels"
  | "pageFieldValues";

interface TableStyleEntry {
  key: string;
  name: string;
  elements: Array<{ type: PivotStyleElementType; dxfId: number }>;
}

function colorRgb(value?: ColorStyle) {
  const hex = colorHex(value);
  if (!hex) return undefined;
  return toArgbColor(hex);
}

// `"16A34A"`, `"#16A34A"` and `{ rgb: "16A34A" }` are one color, so they share one style entry.
function colorKeyReplacer(key: string, value: unknown) {
  return key === "color" ? colorRgb(value as ColorStyle | undefined) : value;
}

function fontKey(font?: FontStyle) {
  if (!font) return "";
  return JSON.stringify(font, colorKeyReplacer);
}

function fillKey(fill?: FillStyle) {
  if (!fill) return "";
  return JSON.stringify(fill, colorKeyReplacer);
}

function borderKey(border?: BorderStyle) {
  if (!border) return "";
  return JSON.stringify(border, colorKeyReplacer);
}

function serializeFont(font?: FontStyle) {
  if (!font) return xmlElement("font", undefined, []);

  const children: string[] = [];
  if (font.bold) children.push(xmlSelfClosing("b"));
  if (font.italic) children.push(xmlSelfClosing("i"));
  if (font.underline) children.push(xmlSelfClosing("u"));
  if (font.strike) children.push(xmlSelfClosing("strike"));
  if (font.color) children.push(xmlSelfClosing("color", { rgb: colorRgb(font.color) }));
  if (font.size !== undefined) children.push(xmlSelfClosing("sz", { val: font.size }));
  if (font.name) children.push(xmlSelfClosing("name", { val: font.name }));
  return xmlElement("font", undefined, children);
}

function serializeFill(fill?: FillStyle) {
  if (!fill?.color) {
    return xmlElement("fill", undefined, xmlSelfClosing("patternFill", { patternType: "none" }));
  }

  return xmlElement(
    "fill",
    undefined,
    xmlElement("patternFill", { patternType: "solid" }, [
      xmlSelfClosing("fgColor", { rgb: colorRgb(fill.color) }),
      xmlSelfClosing("bgColor", { indexed: 64 }),
    ]),
  );
}

function serializeDifferentialFill(fill?: FillStyle) {
  if (!fill?.color) {
    return undefined;
  }

  // Excel reads a differential solid fill from its background colour; other readers from the foreground.
  return xmlElement(
    "fill",
    undefined,
    xmlElement("patternFill", { patternType: "solid" }, [
      xmlSelfClosing("fgColor", { rgb: colorRgb(fill.color) }),
      xmlSelfClosing("bgColor", { rgb: colorRgb(fill.color) }),
    ]),
  );
}

function serializeBorder(border?: AreaBorderStyle) {
  const side = (name: string, value?: { style?: string; color?: ColorStyle }) => {
    if (!value?.style) return xmlSelfClosing(name);
    return xmlElement(
      name,
      { style: value.style },
      value.color ? xmlSelfClosing("color", { rgb: colorRgb(value.color) }) : "",
    );
  };

  return xmlElement("border", undefined, [
    side("left", border?.left),
    side("right", border?.right),
    side("top", border?.top),
    side("bottom", border?.bottom),
    xmlSelfClosing("diagonal"),
    border?.vertical ? side("vertical", border.vertical) : "",
    border?.horizontal ? side("horizontal", border.horizontal) : "",
  ]);
}

function serializeAlignment(style: CellStyle) {
  if (!style.alignment) return "";
  return xmlSelfClosing("alignment", {
    horizontal: style.alignment.horizontal,
    vertical: style.alignment.vertical,
    wrapText: style.alignment.wrapText ? 1 : undefined,
    shrinkToFit: style.alignment.shrinkToFit ? 1 : undefined,
    textRotation: style.alignment.textRotation,
    indent: style.alignment.indent,
    readingOrder:
      style.alignment.readingOrder === "ltr"
        ? 1
        : style.alignment.readingOrder === "rtl"
          ? 2
          : undefined,
  });
}

function serializeProtection(style: CellStyle) {
  if (!style.protection) return "";

  return xmlSelfClosing("protection", {
    locked: style.protection.locked === false ? 0 : undefined,
    hidden: style.protection.hidden ? 1 : undefined,
  });
}

function serializeCellControlExtension(style: CellStyle) {
  if (getCellControl(style) !== "checkbox") {
    return "";
  }

  return xmlElement(
    "extLst",
    undefined,
    xmlElement(
      "ext",
      {
        uri: "{C7286773-470A-42A8-94C5-96B5CB345126}",
        "xmlns:xfpb": "http://schemas.microsoft.com/office/spreadsheetml/2022/featurepropertybag",
      },
      xmlSelfClosing("xfpb:xfComplement", { i: 0 }),
    ),
  );
}

export interface StylesCheckpoint {
  fonts: number;
  fills: number;
  borders: number;
  xfs: number;
  nextNumFmtId: number;
}

function dropFrom(entries: unknown[], indexByKey: Map<string, number>, length: number) {
  if (entries.length === length) return;
  entries.length = length;
  for (const [key, index] of indexByKey) if (index >= length) indexByKey.delete(key);
}

export class StylesCollector {
  private readonly fonts: FontEntry[] = [{ key: "", value: { name: "Calibri", size: 11 } }];
  private readonly fills: FillEntry[] = [
    { key: "__none__", value: {} },
    { key: "__gray125__", value: { color: { rgb: "CCCCCC" } } },
  ];
  private readonly borders: BorderEntry[] = [{ key: "", value: {} }];
  private readonly xfs: XfEntry[] = [
    { key: "", numFmt: "", fontId: 0, fillId: 0, borderId: 0, style: {} },
  ];
  private readonly dxfs: DxfEntry[] = [];
  private readonly fontMap = new Map<string, number>([["", 0]]);
  private readonly fillMap = new Map<string, number>([
    ["__none__", 0],
    ["__gray125__", 1],
  ]);
  private readonly borderMap = new Map<string, number>([["", 0]]);
  private readonly xfMap = new Map<string, number>([["", 0]]);
  private readonly dxfMap = new Map<string, number>();
  private readonly tableStyles: TableStyleEntry[] = [];
  private readonly tableStyleMap = new Map<string, string>();
  private readonly numFmtIds = new Map<string, number>();
  private nextNumFmtId = 164;
  /** Set once `styles.xml` is written: a style added later would have no entry in it. */
  private written = false;

  private assertNotWritten(kind: string) {
    if (this.written) {
      throw new Error(
        `typed-xlsx: a ${kind} was registered after styles.xml was written. This is a bug in typed-xlsx; please report it.`,
      );
    }
  }

  /** Marks the registered styles, so the ones a failed stream batch added can be dropped. */
  checkpoint(): StylesCheckpoint {
    return {
      fonts: this.fonts.length,
      fills: this.fills.length,
      borders: this.borders.length,
      xfs: this.xfs.length,
      nextNumFmtId: this.nextNumFmtId,
    };
  }

  /** Drops every cell style, font, fill, border and number format added since `checkpoint()`. */
  rollback(checkpoint: StylesCheckpoint) {
    dropFrom(this.fonts, this.fontMap, checkpoint.fonts);
    dropFrom(this.fills, this.fillMap, checkpoint.fills);
    dropFrom(this.borders, this.borderMap, checkpoint.borders);
    dropFrom(this.xfs, this.xfMap, checkpoint.xfs);
    for (const [format, id] of this.numFmtIds) {
      if (id >= checkpoint.nextNumFmtId) this.numFmtIds.delete(format);
    }
    this.nextNumFmtId = checkpoint.nextNumFmtId;
  }

  /** The font of a registered cell style, which rich text runs build on. */
  fontOfStyle(styleIndex: number | undefined): FontStyle | undefined {
    const xf = styleIndex ? this.xfs[styleIndex] : undefined;
    return xf ? this.fonts[xf.fontId]?.value : undefined;
  }

  addStyle(style?: CellStyle) {
    if (!style) return 0;

    const fontId = this.addFont(style.font);
    const fillId = this.addFill(style.fill);
    const borderId = this.addBorder(style.border);
    const numFmt = style.numFmt ?? "";
    const key = JSON.stringify({
      fontId,
      fillId,
      borderId,
      numFmt,
      cellControl: getCellControl(style),
      alignment: style.alignment,
      protection: style.protection,
    });
    const existing = this.xfMap.get(key);
    if (existing !== undefined) return existing;

    this.assertNotWritten("cell style");
    assertCellStyleFits(style);
    const index = this.xfs.length;
    if (index >= EXCEL_MAX_CELL_FORMATS) throw new CellFormatLimitError();
    this.xfs.push({
      key,
      numFmt,
      fontId,
      fillId,
      borderId,
      style,
    });
    this.xfMap.set(key, index);
    return index;
  }

  addDifferentialStyle(style?: DifferentialStyle) {
    if (!style) {
      return undefined;
    }

    const key = JSON.stringify(style);
    const existing = this.dxfMap.get(key);
    if (existing !== undefined) return existing;

    this.assertNotWritten("conditional formatting style");
    const index = this.dxfs.length;
    this.dxfs.push({ key, style });
    this.dxfMap.set(key, index);
    return index;
  }

  /** Name of a custom pivot table style made of these elements, registering it when needed. */
  addPivotTableStyle(
    elements: ReadonlyArray<{ type: PivotStyleElementType; style: DifferentialStyle }>,
  ) {
    const key = JSON.stringify(elements);
    const existing = this.tableStyleMap.get(key);
    if (existing !== undefined) return existing;

    this.assertNotWritten("pivot table style");
    const name = `typed-xlsx Pivot ${this.tableStyles.length + 1}`;
    this.tableStyles.push({
      key,
      name,
      elements: elements.map((element) => ({
        type: element.type,
        dxfId: this.addDifferentialStyle(element.style)!,
      })),
    });
    this.tableStyleMap.set(key, name);
    return name;
  }

  private addFont(font?: FontStyle) {
    const key = fontKey(font);
    const existing = this.fontMap.get(key);
    if (existing !== undefined) return existing;
    const index = this.fonts.length;
    this.fonts.push({ key, value: font ?? {} });
    this.fontMap.set(key, index);
    return index;
  }

  private addFill(fill?: FillStyle) {
    // A fill without a color is Excel's default fill: a second "none" entry would read as an
    // explicit fill and hide the banding of native table styles.
    if (!fill?.color) return 0;
    const key = fillKey(fill);
    const existing = this.fillMap.get(key);
    if (existing !== undefined) return existing;
    const index = this.fills.length;
    this.fills.push({ key, value: fill ?? {} });
    this.fillMap.set(key, index);
    return index;
  }

  private addBorder(border?: BorderStyle) {
    const key = borderKey(border);
    const existing = this.borderMap.get(key);
    if (existing !== undefined) return existing;
    const index = this.borders.length;
    this.borders.push({ key, value: border ?? {} });
    this.borderMap.set(key, index);
    return index;
  }

  /** Id of a custom number format, registering it when needed. */
  numberFormatId(format: string) {
    return this.numFmtId(format);
  }

  private numFmtId(format: string) {
    if (!format) return 0;
    const existing = this.numFmtIds.get(format);
    if (existing !== undefined) return existing;
    this.assertNotWritten("number format");
    const id = this.nextNumFmtId++;
    this.numFmtIds.set(format, id);
    return id;
  }

  hasFeaturePropertyBag() {
    return this.xfs.some((xf) => getCellControl(xf.style) !== undefined);
  }

  toXml() {
    for (const xf of this.xfs) {
      if (xf.numFmt) {
        this.numFmtId(xf.numFmt);
      }
    }
    // A conditional style's number format takes an id from the same table: id 0 is General.
    for (const dxf of this.dxfs) {
      if (dxf.style.numFmt) {
        this.numFmtId(dxf.style.numFmt);
      }
    }

    this.written = true;

    const numFmtEntries = [...this.numFmtIds.entries()].map(([format, id]) =>
      xmlSelfClosing("numFmt", { numFmtId: id, formatCode: format }),
    );

    return xmlDocument(
      "styleSheet",
      { xmlns: "http://schemas.openxmlformats.org/spreadsheetml/2006/main" },
      [
        ...(numFmtEntries.length > 0
          ? [xmlElement("numFmts", { count: numFmtEntries.length }, numFmtEntries)]
          : []),
        xmlElement(
          "fonts",
          { count: this.fonts.length },
          this.fonts.map((font) => serializeFont(font.value)),
        ),
        xmlElement(
          "fills",
          { count: this.fills.length },
          this.fills.map((fill) => serializeFill(fill.value)),
        ),
        xmlElement(
          "borders",
          { count: this.borders.length },
          this.borders.map((border) => serializeBorder(border.value)),
        ),
        xmlElement(
          "cellStyleXfs",
          { count: 1 },
          xmlSelfClosing("xf", { numFmtId: 0, fontId: 0, fillId: 0, borderId: 0 }),
        ),
        xmlElement(
          "cellXfs",
          { count: this.xfs.length },
          this.xfs.map((xf) =>
            xmlElement(
              "xf",
              {
                numFmtId: this.numFmtId(xf.numFmt),
                fontId: xf.fontId,
                fillId: xf.fillId,
                borderId: xf.borderId,
                xfId: 0,
                applyNumberFormat: xf.numFmt ? 1 : undefined,
                applyFont: xf.fontId ? 1 : undefined,
                applyFill: xf.fillId ? 1 : undefined,
                applyBorder: xf.borderId ? 1 : undefined,
                applyAlignment: xf.style.alignment ? 1 : undefined,
                applyProtection: xf.style.protection ? 1 : undefined,
              },
              [
                xf.style.alignment ? serializeAlignment(xf.style) : "",
                xf.style.protection ? serializeProtection(xf.style) : "",
                serializeCellControlExtension(xf.style),
              ],
            ),
          ),
        ),
        xmlElement(
          "cellStyles",
          { count: 1 },
          xmlSelfClosing("cellStyle", { name: "Normal", xfId: 0, builtinId: 0 }),
        ),
        xmlElement(
          "dxfs",
          { count: this.dxfs.length },
          this.dxfs.map((dxf) =>
            serializeDxf(dxf.style, dxf.style.numFmt ? this.numFmtId(dxf.style.numFmt) : 0),
          ),
        ),
        this.tableStyles.length > 0
          ? xmlElement(
              "tableStyles",
              {
                count: this.tableStyles.length,
                defaultTableStyle: "TableStyleMedium2",
                defaultPivotStyle: "PivotStyleLight16",
              },
              this.tableStyles.map((style) =>
                xmlElement(
                  "tableStyle",
                  { name: style.name, table: 0, count: style.elements.length },
                  style.elements.map((element) =>
                    xmlSelfClosing("tableStyleElement", {
                      type: element.type,
                      dxfId: element.dxfId,
                    }),
                  ),
                ),
              ),
            )
          : "",
      ],
    );
  }
}

function serializeDxf(style: DifferentialStyle, numFmtId: number) {
  // CT_Dxf order: font, numFmt, fill, alignment, protection, border. Excel repairs the file when
  // the children are out of order.
  const children = [] as string[];

  if (style.font) {
    children.push(serializeFont(style.font));
  }

  if (style.numFmt) {
    children.push(xmlSelfClosing("numFmt", { numFmtId, formatCode: style.numFmt }));
  }

  if (style.fill) {
    const fill = serializeDifferentialFill(style.fill);
    if (fill) {
      children.push(fill);
    }
  }

  if (style.alignment) {
    children.push(serializeAlignment(style as CellStyle));
  }

  if (style.border) {
    children.push(serializeBorder(style.border));
  }

  return xmlElement("dxf", undefined, children);
}
