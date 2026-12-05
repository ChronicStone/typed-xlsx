import { xmlDocument, xmlElement, xmlEscape } from "./xml";

/** File properties shown in Excel's File > Info and the operating system's file details. */
export interface WorkbookProperties {
  title?: string;
  subject?: string;
  /** Shown as Author; written as the document's creator. */
  author?: string;
  /** Tags. An array is joined with `"; "`. */
  keywords?: string | readonly string[];
  /** Shown as Comments. */
  description?: string;
  category?: string;
  company?: string;
  /** Written only when given, so the same rows always give the same file. */
  created?: Date;
  /** Written only when given, so the same rows always give the same file. */
  modified?: Date;
}

export const CORE_PROPERTIES_PATH = "docProps/core.xml";
export const CORE_PROPERTIES_CONTENT_TYPE =
  "application/vnd.openxmlformats-package.core-properties+xml";
export const CORE_PROPERTIES_RELATIONSHIP =
  "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties";
export const APP_PROPERTIES_PATH = "docProps/app.xml";
export const APP_PROPERTIES_CONTENT_TYPE =
  "application/vnd.openxmlformats-officedocument.extended-properties+xml";
export const APP_PROPERTIES_RELATIONSHIP =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties";

/** The docProps parts to write, or none when no property is set. */
export interface DocumentPropertyParts {
  core?: string;
  app?: string;
}

/** Throws on an invalid Date, when the workbook is created. */
export function assertWorkbookProperties(properties: WorkbookProperties | undefined) {
  for (const key of ["created", "modified"] as const) {
    const value = properties?.[key];
    if (value !== undefined && (!(value instanceof Date) || Number.isNaN(value.getTime()))) {
      throw new Error(`Workbook property ${key} is an invalid Date.`);
    }
  }
}

function text(name: string, value: string | undefined) {
  return value === undefined ? [] : [xmlElement(name, undefined, xmlEscape(value))];
}

// W3CDTF in UTC, to the second, as Excel writes it.
function w3cdtf(name: string, value: Date | undefined) {
  if (value === undefined) return [];
  const iso = value.toISOString().replace(/\.\d{3}Z$/, "Z");
  return [xmlElement(name, { "xsi:type": "dcterms:W3CDTF" }, iso)];
}

export function serializeDocumentProperties(
  properties: WorkbookProperties | undefined,
): DocumentPropertyParts {
  if (!properties) return {};
  const keywords =
    typeof properties.keywords === "string" ? properties.keywords : properties.keywords?.join("; ");
  const coreChildren = [
    ...text("dc:title", properties.title),
    ...text("dc:subject", properties.subject),
    ...text("dc:creator", properties.author),
    ...text("cp:keywords", keywords),
    ...text("dc:description", properties.description),
    ...text("cp:category", properties.category),
    ...w3cdtf("dcterms:created", properties.created),
    ...w3cdtf("dcterms:modified", properties.modified),
  ];
  const parts: DocumentPropertyParts = {};
  if (coreChildren.length > 0) {
    parts.core = xmlDocument(
      "cp:coreProperties",
      {
        "xmlns:cp": "http://schemas.openxmlformats.org/package/2006/metadata/core-properties",
        "xmlns:dc": "http://purl.org/dc/elements/1.1/",
        "xmlns:dcterms": "http://purl.org/dc/terms/",
        "xmlns:dcmitype": "http://purl.org/dc/dcmitype/",
        "xmlns:xsi": "http://www.w3.org/2001/XMLSchema-instance",
      },
      coreChildren,
    );
  }
  if (properties.company !== undefined) {
    parts.app = xmlDocument(
      "Properties",
      {
        xmlns: "http://schemas.openxmlformats.org/officeDocument/2006/extended-properties",
        "xmlns:vt": "http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes",
      },
      text("Company", properties.company),
    );
  }
  return parts;
}
