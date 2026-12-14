import type { BufferedWorkbookPlan } from "../workbook/types";
import {
  DeflatePool,
  supportsCompressedSpool,
  ZipBuilder,
  ZipStreamWriter,
  type ZipChunkSink,
  type ZipEntrySource,
} from "../archive/zip";
import { serializeBufferedWorkbookPlan } from "./workbook";
import { xmlDocument, xmlElement, xmlSelfClosing } from "./xml";
import type { ImageMediaType } from "../image/types";
import { CHART_CONTENT_TYPE } from "./chart";
import { COMMENTS_CONTENT_TYPE, VML_DRAWING_CONTENT_TYPE } from "./comments";
import {
  PIVOT_CACHE_CONTENT_TYPE,
  PIVOT_CACHE_RELATIONSHIP,
  PIVOT_TABLE_CONTENT_TYPE,
} from "./pivot";
import type { WorkbookBinaryPart, WorkbookXmlPart } from "./workbook";
import {
  FEATURE_PROPERTY_BAG_CONTENT_TYPE,
  FEATURE_PROPERTY_BAG_PATH,
  FEATURE_PROPERTY_BAG_RELATIONSHIP_TYPE,
} from "./feature-property-bag";
import {
  APP_PROPERTIES_CONTENT_TYPE,
  APP_PROPERTIES_PATH,
  APP_PROPERTIES_RELATIONSHIP,
  CORE_PROPERTIES_CONTENT_TYPE,
  CORE_PROPERTIES_PATH,
  CORE_PROPERTIES_RELATIONSHIP,
  serializeDocumentProperties,
  type DocumentPropertyParts,
} from "./doc-props";

export interface WorkbookPackagePartSource {
  path: string;
  source: ZipEntrySource;
}

export function writeContentTypesXml(
  sheetCount: number,
  hasSharedStrings: boolean,
  tableCount: number,
  drawingCount = 0,
  mediaTypes: ImageMediaType[] = [],
  hasFeaturePropertyBag = false,
  chartCount = 0,
  pivotCount = 0,
  commentCount = 0,
  documentProperties: DocumentPropertyParts = {},
) {
  const uniqueMediaTypes = [...new Set(mediaTypes)];
  const overrides = [
    xmlSelfClosing("Override", {
      PartName: "/xl/workbook.xml",
      ContentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml",
    }),
    ...Array.from({ length: sheetCount }, (_, index) =>
      xmlSelfClosing("Override", {
        PartName: `/xl/worksheets/sheet${index + 1}.xml`,
        ContentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml",
      }),
    ),
    xmlSelfClosing("Override", {
      PartName: "/xl/styles.xml",
      ContentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml",
    }),
    ...(hasFeaturePropertyBag
      ? [
          xmlSelfClosing("Override", {
            PartName: `/${FEATURE_PROPERTY_BAG_PATH}`,
            ContentType: FEATURE_PROPERTY_BAG_CONTENT_TYPE,
          }),
        ]
      : []),
    ...(hasSharedStrings
      ? [
          xmlSelfClosing("Override", {
            PartName: "/xl/sharedStrings.xml",
            ContentType:
              "application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml",
          }),
        ]
      : []),
    ...Array.from({ length: tableCount }, (_, index) =>
      xmlSelfClosing("Override", {
        PartName: `/xl/tables/table${index + 1}.xml`,
        ContentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml",
      }),
    ),
    ...Array.from({ length: drawingCount }, (_, index) =>
      xmlSelfClosing("Override", {
        PartName: `/xl/drawings/drawing${index + 1}.xml`,
        ContentType: "application/vnd.openxmlformats-officedocument.drawing+xml",
      }),
    ),
    ...Array.from({ length: chartCount }, (_, index) =>
      xmlSelfClosing("Override", {
        PartName: `/xl/charts/chart${index + 1}.xml`,
        ContentType: CHART_CONTENT_TYPE,
      }),
    ),
    ...Array.from({ length: pivotCount }, (_, index) => [
      xmlSelfClosing("Override", {
        PartName: `/xl/pivotCache/pivotCacheDefinition${index + 1}.xml`,
        ContentType: PIVOT_CACHE_CONTENT_TYPE,
      }),
      xmlSelfClosing("Override", {
        PartName: `/xl/pivotTables/pivotTable${index + 1}.xml`,
        ContentType: PIVOT_TABLE_CONTENT_TYPE,
      }),
    ]).flat(),
    ...Array.from({ length: commentCount }, (_, index) =>
      xmlSelfClosing("Override", {
        PartName: `/xl/comments${index + 1}.xml`,
        ContentType: COMMENTS_CONTENT_TYPE,
      }),
    ),
    ...(documentProperties.core
      ? [
          xmlSelfClosing("Override", {
            PartName: `/${CORE_PROPERTIES_PATH}`,
            ContentType: CORE_PROPERTIES_CONTENT_TYPE,
          }),
        ]
      : []),
    ...(documentProperties.app
      ? [
          xmlSelfClosing("Override", {
            PartName: `/${APP_PROPERTIES_PATH}`,
            ContentType: APP_PROPERTIES_CONTENT_TYPE,
          }),
        ]
      : []),
  ];

  return xmlDocument(
    "Types",
    {
      xmlns: "http://schemas.openxmlformats.org/package/2006/content-types",
    },
    [
      xmlSelfClosing("Default", {
        Extension: "rels",
        ContentType: "application/vnd.openxmlformats-package.relationships+xml",
      }),
      xmlSelfClosing("Default", {
        Extension: "xml",
        ContentType: "application/xml",
      }),
      ...(uniqueMediaTypes.includes("image/png")
        ? [xmlSelfClosing("Default", { Extension: "png", ContentType: "image/png" })]
        : []),
      ...(uniqueMediaTypes.includes("image/jpeg")
        ? [xmlSelfClosing("Default", { Extension: "jpeg", ContentType: "image/jpeg" })]
        : []),
      ...(commentCount > 0
        ? [xmlSelfClosing("Default", { Extension: "vml", ContentType: VML_DRAWING_CONTENT_TYPE })]
        : []),
      ...overrides,
    ],
  );
}

export function writeRootRelationshipsXml(documentProperties: DocumentPropertyParts = {}) {
  return xmlDocument(
    "Relationships",
    {
      xmlns: "http://schemas.openxmlformats.org/package/2006/relationships",
    },
    [
      xmlSelfClosing("Relationship", {
        Id: "rId1",
        Type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument",
        Target: "xl/workbook.xml",
      }),
      ...(documentProperties.core
        ? [
            xmlSelfClosing("Relationship", {
              Id: "rId2",
              Type: CORE_PROPERTIES_RELATIONSHIP,
              Target: CORE_PROPERTIES_PATH,
            }),
          ]
        : []),
      ...(documentProperties.app
        ? [
            xmlSelfClosing("Relationship", {
              Id: "rId3",
              Type: APP_PROPERTIES_RELATIONSHIP,
              Target: APP_PROPERTIES_PATH,
            }),
          ]
        : []),
    ],
  );
}

export function writeWorkbookRelationshipsXml(
  sheetCount: number,
  hasSharedStrings: boolean,
  hasFeaturePropertyBag = false,
  pivotCount = 0,
) {
  const relationships = [
    ...Array.from({ length: sheetCount }, (_, index) =>
      xmlSelfClosing("Relationship", {
        Id: `rId${index + 1}`,
        Type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet",
        Target: `worksheets/sheet${index + 1}.xml`,
      }),
    ),
    xmlSelfClosing("Relationship", {
      Id: `rId${sheetCount + 1}`,
      Type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles",
      Target: "styles.xml",
    }),
  ];
  let nextRelationshipId = sheetCount + 2;

  if (hasSharedStrings) {
    relationships.push(
      xmlSelfClosing("Relationship", {
        Id: `rId${nextRelationshipId}`,
        Type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings",
        Target: "sharedStrings.xml",
      }),
    );
    nextRelationshipId += 1;
  }

  if (hasFeaturePropertyBag) {
    relationships.push(
      xmlSelfClosing("Relationship", {
        Id: `rId${nextRelationshipId}`,
        Type: FEATURE_PROPERTY_BAG_RELATIONSHIP_TYPE,
        Target: "featurePropertyBag/featurePropertyBag.xml",
      }),
    );
  }

  for (let index = 1; index <= pivotCount; index += 1) {
    relationships.push(
      xmlSelfClosing("Relationship", {
        Id: `rIdPivotCache${index}`,
        Type: PIVOT_CACHE_RELATIONSHIP,
        Target: `pivotCache/pivotCacheDefinition${index}.xml`,
      }),
    );
  }

  return xmlDocument(
    "Relationships",
    {
      xmlns: "http://schemas.openxmlformats.org/package/2006/relationships",
    },
    relationships,
  );
}

export function writeMinimalStylesXml() {
  return xmlDocument(
    "styleSheet",
    {
      xmlns: "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
    },
    [
      xmlElement("fonts", { count: 1 }, xmlSelfClosing("font")),
      xmlElement("fills", { count: 2 }, [
        xmlSelfClosing("fill", undefined),
        xmlElement("fill", undefined, xmlSelfClosing("patternFill", { patternType: "gray125" })),
      ]),
      xmlElement("borders", { count: 1 }, xmlSelfClosing("border")),
      xmlElement(
        "cellStyleXfs",
        { count: 1 },
        xmlSelfClosing("xf", { numFmtId: 0, fontId: 0, fillId: 0, borderId: 0 }),
      ),
      xmlElement(
        "cellXfs",
        { count: 1 },
        xmlSelfClosing("xf", { numFmtId: 0, fontId: 0, fillId: 0, borderId: 0, xfId: 0 }),
      ),
      xmlElement(
        "cellStyles",
        { count: 1 },
        xmlSelfClosing("cellStyle", { name: "Normal", xfId: 0, builtinId: 0 }),
      ),
    ],
  );
}

type XlsxPackageOptions = Parameters<typeof createXlsxZip>[1];

function documentPropertyEntries(
  parts: DocumentPropertyParts | undefined,
): Array<[string, string]> {
  return [
    ...(parts?.core ? [[CORE_PROPERTIES_PATH, parts.core] as [string, string]] : []),
    ...(parts?.app ? [[APP_PROPERTIES_PATH, parts.app] as [string, string]] : []),
  ];
}

function planBufferedWorkbookPackage(plan: BufferedWorkbookPlan, compression?: DeflatePool) {
  const xml = serializeBufferedWorkbookPlan(plan, compression);
  // Counted from the parts: the workbook can add a hidden lookup sheet after the planned ones.
  const worksheetCount = xml.parts.filter((part) =>
    /^xl\/worksheets\/sheet\d+\.xml$/.test(part.path),
  ).length;
  const hasSharedStrings = xml.parts.some((part) => part.path === "xl/sharedStrings.xml");
  const tableCount = xml.parts.filter((part) => part.path.startsWith("xl/tables/")).length;
  const drawingCount = xml.parts.filter((part) =>
    part.path.startsWith("xl/drawings/drawing"),
  ).length;
  const chartCount = xml.parts.filter((part) => part.path.startsWith("xl/charts/chart")).length;
  const pivotCount = xml.parts.filter((part) =>
    part.path.startsWith("xl/pivotCache/pivotCacheDefinition"),
  ).length;
  const hasFeaturePropertyBag = xml.parts.some((part) => part.path === FEATURE_PROPERTY_BAG_PATH);
  const commentCount = xml.parts.filter((part) => /^xl\/comments\d+\.xml$/.test(part.path)).length;
  const options: XlsxPackageOptions = {
    commentCount,
    worksheetCount,
    hasSharedStrings,
    tableCount,
    drawingCount,
    chartCount,
    pivotCount,
    hasFeaturePropertyBag,
    mediaTypes: xml.binaryParts.flatMap((part) => (part.mediaType ? [part.mediaType] : [])),
    binaryParts: xml.binaryParts,
    documentProperties: serializeDocumentProperties(plan.properties),
  };

  return { parts: xml.parts, options };
}

export function buildBufferedWorkbookXlsx(plan: BufferedWorkbookPlan) {
  const { parts, options } = planBufferedWorkbookPackage(plan);

  return buildXlsxPackage(parts, options);
}

/** Like `buildBufferedWorkbookXlsx`, but compresses with `CompressionStream` when zlib is absent. */
export async function buildBufferedWorkbookXlsxAsync(plan: BufferedWorkbookPlan) {
  const { parts, options } = planBufferedWorkbookPackage(
    plan,
    supportsCompressedSpool() ? new DeflatePool() : undefined,
  );

  return await createXlsxZip(parts, options).buildAsync();
}

export function buildXlsxPackage(parts: WorkbookXmlPart[], options: XlsxPackageOptions) {
  return createXlsxZip(parts, options).build();
}

function createXlsxZip(
  parts: WorkbookXmlPart[],
  options: {
    worksheetCount: number;
    hasSharedStrings: boolean;
    tableCount: number;
    drawingCount?: number;
    chartCount?: number;
    pivotCount?: number;
    commentCount?: number;
    hasFeaturePropertyBag?: boolean;
    mediaTypes?: ImageMediaType[];
    documentProperties?: DocumentPropertyParts;
    binaryParts?: WorkbookBinaryPart[];
  },
) {
  const zip = new ZipBuilder();
  const encoder = new TextEncoder();
  const hasStyles = parts.some((part) => part.path === "xl/styles.xml");
  const hasFeaturePropertyBag =
    options.hasFeaturePropertyBag ?? parts.some((part) => part.path === FEATURE_PROPERTY_BAG_PATH);

  zip.add(
    "[Content_Types].xml",
    encoder.encode(
      writeContentTypesXml(
        options.worksheetCount,
        options.hasSharedStrings,
        options.tableCount,
        options.drawingCount ?? 0,
        options.mediaTypes ?? [],
        hasFeaturePropertyBag,
        options.chartCount ?? 0,
        options.pivotCount ?? 0,
        options.commentCount ?? 0,
        options.documentProperties,
      ),
    ),
  );
  zip.add("_rels/.rels", encoder.encode(writeRootRelationshipsXml(options.documentProperties)));
  for (const [path, xml] of documentPropertyEntries(options.documentProperties)) {
    zip.add(path, encoder.encode(xml));
  }
  zip.add(
    "xl/_rels/workbook.xml.rels",
    encoder.encode(
      writeWorkbookRelationshipsXml(
        options.worksheetCount,
        options.hasSharedStrings,
        hasFeaturePropertyBag,
        options.pivotCount ?? 0,
      ),
    ),
  );
  if (!hasStyles) {
    zip.add("xl/styles.xml", encoder.encode(writeMinimalStylesXml()));
  }

  for (const part of parts) {
    zip.add(part.path, part.encoded ?? encoder.encode(part.xml));
  }
  for (const part of options.binaryParts ?? []) {
    zip.add(part.path, part.data);
  }

  return zip;
}

export async function writeXlsxPackageToSink(
  parts: WorkbookPackagePartSource[],
  options: {
    worksheetCount: number;
    hasSharedStrings: boolean;
    tableCount: number;
    drawingCount?: number;
    chartCount?: number;
    pivotCount?: number;
    commentCount?: number;
    hasFeaturePropertyBag?: boolean;
    mediaTypes?: ImageMediaType[];
    documentProperties?: DocumentPropertyParts;
  },
  sink: ZipChunkSink,
) {
  const zip = new ZipStreamWriter(sink);
  const hasStyles = parts.some((part) => part.path === "xl/styles.xml");
  const hasFeaturePropertyBag =
    options.hasFeaturePropertyBag ?? parts.some((part) => part.path === FEATURE_PROPERTY_BAG_PATH);

  await zip.add(
    "[Content_Types].xml",
    writeContentTypesXml(
      options.worksheetCount,
      options.hasSharedStrings,
      options.tableCount,
      options.drawingCount ?? 0,
      options.mediaTypes ?? [],
      hasFeaturePropertyBag,
      options.chartCount ?? 0,
      options.pivotCount ?? 0,
      options.commentCount ?? 0,
      options.documentProperties,
    ),
  );
  await zip.add("_rels/.rels", writeRootRelationshipsXml(options.documentProperties));
  for (const [path, xml] of documentPropertyEntries(options.documentProperties)) {
    await zip.add(path, xml);
  }
  await zip.add(
    "xl/_rels/workbook.xml.rels",
    writeWorkbookRelationshipsXml(
      options.worksheetCount,
      options.hasSharedStrings,
      hasFeaturePropertyBag,
      options.pivotCount ?? 0,
    ),
  );
  if (!hasStyles) {
    await zip.add("xl/styles.xml", writeMinimalStylesXml());
  }

  for (const part of parts) {
    await zip.add(part.path, part.source);
  }

  await zip.finalize();
}
