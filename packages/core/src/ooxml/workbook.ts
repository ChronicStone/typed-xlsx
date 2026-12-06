import type { BufferedWorkbookPlan, ResolvedWorkbookProtectionOptions } from "../workbook/types";
import { createSharedStringsCollector, writeSharedStringsXml } from "./shared-strings";
import { serializeWorksheet } from "./worksheet";
import { StylesCollector } from "../styles/collector";
import { formulaText, xmlDocument, xmlElement, xmlSelfClosing, xstring } from "./xml";
import type { SheetVisibility } from "../print/types";
import {
  assertVisibleSheet,
  buildPrintAreaDefinedName,
  buildPrintTitlesDefinedName,
  printTargets,
  type WorkbookDefinedName,
} from "../workbook/internal/sheet-setup";
import { layoutSheet, layoutTables } from "../workbook/internal/layout";
import { getBufferedReportChrome } from "../workbook/internal/report-chrome";
import {
  createCrossTableFormulaResolver,
  locateTables,
  resolveCrossTableXml,
} from "../workbook/internal/cross-table";
import { createLookupListRegistry, LOOKUP_LIST_SHEET_NAME } from "../validation/lookup-lists";
import { buildWorksheetNames } from "./sheet-names";
import { writeWorksheetRelationshipsXml } from "./table";
import { hashExcelProtectionPassword } from "./protection";
import { partitionWorksheetHyperlinks } from "./worksheet-parts";
import {
  createWorksheetDrawingPart,
  createWorksheetMediaRegistry,
  writeWorksheetDrawingRelationship,
  type WorksheetDrawingPart,
} from "./drawing";
import type { ImageMediaType } from "../image/types";
import { FEATURE_PROPERTY_BAG_PATH, writeFeaturePropertyBagXml } from "./feature-property-bag";
import { missingCoreFeature } from "../workbook/internal/features";
import { PIVOT_TABLE_RELATIONSHIP, writeWorkbookPivotCachesXml } from "./pivot";
import {
  createNoteAuthors,
  createVmlShapeBlocks,
  writeNoteParts,
  writeNoteRelationships,
  type WorksheetNote,
} from "./comments";

export interface WorkbookXmlPart {
  path: string;
  xml: string;
}

export interface WorkbookBinaryPart {
  path: string;
  data: Uint8Array;
  mediaType?: ImageMediaType;
}

export interface BufferedWorkbookXml {
  parts: WorkbookXmlPart[];
  binaryParts: WorkbookBinaryPart[];
}

export interface WorkbookSheetEntry {
  name: string;
  state?: SheetVisibility;
}

/** `xl/workbook.xml` for both builders. Sheet names are the final, cleaned ones. */
export function writeWorkbookXml(params: {
  sheets: WorkbookSheetEntry[];
  protection?: ResolvedWorkbookProtectionOptions;
  definedNames?: WorkbookDefinedName[];
  pivotCount: number;
}) {
  assertVisibleSheet(params.sheets);
  const sheets = params.sheets.map((sheet, index) =>
    xmlSelfClosing("sheet", {
      name: xstring(sheet.name),
      sheetId: index + 1,
      state: sheet.state && sheet.state !== "visible" ? sheet.state : undefined,
      "r:id": `rId${index + 1}`,
    }),
  );

  return xmlDocument(
    "workbook",
    {
      xmlns: "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
      "xmlns:r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
    },
    [
      writeWorkbookProtectionXml(params.protection),
      writeWorkbookViewsXml(params.sheets),
      xmlElement("sheets", undefined, sheets),
      writeDefinedNamesXml(params.definedNames ?? []),
      writeWorkbookCalculationXml(),
      writeWorkbookPivotCachesXml(params.pivotCount),
    ],
  );
}

/** Excel opens on the active tab, which must be visible: point it at the first visible sheet. */
function writeWorkbookViewsXml(sheets: WorkbookSheetEntry[]) {
  const firstVisible = sheets.findIndex((sheet) => !sheet.state || sheet.state === "visible");
  if (firstVisible <= 0) return "";

  return xmlElement(
    "bookViews",
    undefined,
    xmlSelfClosing("workbookView", { firstSheet: firstVisible, activeTab: firstVisible }),
  );
}

function writeDefinedNamesXml(definedNames: WorkbookDefinedName[]) {
  if (definedNames.length === 0) return "";

  return xmlElement(
    "definedNames",
    undefined,
    definedNames.map((definedName) =>
      xmlElement(
        "definedName",
        {
          name: definedName.name,
          localSheetId: definedName.localSheetId,
          hidden: definedName.hidden ? 1 : undefined,
        },
        formulaText(definedName.value),
      ),
    ),
  );
}

function writeWorkbookCalculationXml() {
  return xmlSelfClosing("calcPr", {
    calcMode: "auto",
    fullCalcOnLoad: 1,
    forceFullCalc: 1,
  });
}

function writeWorkbookProtectionXml(protection?: ResolvedWorkbookProtectionOptions) {
  if (!protection) {
    return "";
  }

  return xmlSelfClosing("workbookProtection", {
    lockStructure: protection.lockStructure ? 1 : undefined,
    lockWindows: protection.lockWindows ? 1 : undefined,
    workbookPassword: protection.workbookPassword
      ? hashExcelProtectionPassword(protection.workbookPassword)
      : undefined,
  });
}

export function serializeBufferedWorkbookPlan(plan: BufferedWorkbookPlan): BufferedWorkbookXml {
  const sharedStrings = createSharedStringsCollector();
  const styles = new StylesCollector();
  const lookupLists = createLookupListRegistry();
  lookupLists.resolve(
    plan.sheets.flatMap((sheet) => sheet.tables.flatMap((table) => table.dataValidations ?? [])),
  );
  // The lookup sheet comes last, so the index of every other sheet stays the same.
  const sheetNames = buildWorksheetNames([
    ...plan.sheets.map((sheet) => sheet.name),
    ...(lookupLists.hasLists() ? [LOOKUP_LIST_SHEET_NAME] : []),
  ]);
  const sheetLayouts = plan.sheets.map((sheet) =>
    layoutSheet({ layout: sheet.layout, tables: sheet.tables, blocks: sheet.blocks }),
  );
  // KPIs read tables of any sheet, so every table's place is known before a sheet is written.
  if (plan.blockSources) {
    plan.sheets.forEach((sheet, sheetIndex) => {
      for (const positioned of sheetLayouts[sheetIndex]!.tables) {
        const source = plan.blockSources!.get(sheet.name, positioned.table.id);
        if (!source || source.location) continue;
        const bodyRowOffset = positioned.table.excelTable
          ? 1
          : getBufferedReportChrome(positioned.table).bodyRowOffset;
        source.location = {
          worksheetName: sheetNames[sheetIndex]!,
          bodyRow: positioned.rowOffset + bodyRowOffset,
          columnOffset: positioned.columnOffset,
        };
      }
    });
  }
  const worksheetParts: WorkbookXmlPart[] = [];
  const tableParts: WorkbookXmlPart[] = [];
  const drawingParts: WorkbookXmlPart[] = [];
  const chartParts: WorkbookXmlPart[] = [];
  const binaryParts: WorkbookBinaryPart[] = [];
  const pivotParts: WorkbookXmlPart[] = [];
  const charts = plan.features?.charts;
  if (!charts && plan.sheets.some((sheet) => sheet.charts?.length || sheet.pivots?.length)) {
    missingCoreFeature("Charts and pivot tables");
  }
  const objects = charts
    ? charts.resolveObjects(plan.sheets, sheetNames, styles)
    : { charts: [], pivots: [] };
  const chartsBySheet = objects.charts;
  let pivotCount = 0;
  let chartIndex = 0;
  const mediaRegistry = createWorksheetMediaRegistry();
  let tableIndex = 0;
  let drawingIndex = 0;
  let pictureIndex = 0;
  const noteAuthors = createNoteAuthors();
  const sheetNotes: WorksheetNote[][] = [];
  const crossTables = plan.crossTables;
  // Formulas that read report tables hold placeholders until the tables are placed.
  const tableRefs = crossTables
    ? (() => {
        const locations = locateTables(plan.sheets, sheetNames);
        const locate = (key: number) => locations.get(crossTables.tables.get(key)!)!;
        return {
          formula: createCrossTableFormulaResolver(crossTables.nonce, locate),
          xml: (xml: string) => resolveCrossTableXml(xml, crossTables.nonce, locate),
        };
      })()
    : undefined;

  plan.sheets.forEach((sheet, sheetIndex) => {
    const serialized = serializeWorksheet(
      sheet,
      sharedStrings,
      styles,
      tableIndex,
      sheetNames[sheetIndex],
      charts?.mergePivotExtras(objects.pivots[sheetIndex] ?? []),
      plan.textOverflow,
      noteAuthors,
      plan.features?.sparklines,
      plan.blockSources,
      tableRefs?.formula,
    );
    const noteIndex = serialized.notes.length > 0 ? sheetNotes.push(serialized.notes) : undefined;
    const sheetPivots = (objects.pivots[sheetIndex] ?? []).map((pivot, offset) => {
      pivotCount += 1;
      pivotParts.push(
        { path: `xl/pivotCache/pivotCacheDefinition${pivot.cacheIndex}.xml`, xml: pivot.cacheXml },
        { path: `xl/pivotTables/pivotTable${pivot.cacheIndex}.xml`, xml: pivot.tableXml },
        {
          path: `xl/pivotTables/_rels/pivotTable${pivot.cacheIndex}.xml.rels`,
          xml: charts!.writePivotTableRelationshipsXml(pivot.cacheIndex),
        },
      );
      return {
        relId: `rIdPivot${offset + 1}`,
        target: `../pivotTables/pivotTable${pivot.cacheIndex}.xml`,
      };
    });
    const partitionedHyperlinks = partitionWorksheetHyperlinks(serialized.hyperlinks ?? []);
    const sheetCharts = (chartsBySheet[sheetIndex] ?? []).map((chart) => {
      chartIndex += 1;
      const chartPath = `xl/charts/chart${chartIndex}.xml`;
      chartParts.push({ path: chartPath, xml: charts!.writeChartXml(chart) });
      return { name: `Chart ${chartIndex}`, chartPath, anchor: chart.anchor };
    });
    const drawing =
      serialized.images.length > 0 || sheetCharts.length > 0
        ? createWorksheetDrawingPart({
            drawingIndex: drawingIndex + 1,
            imageStartIndex: pictureIndex + 1,
            images: serialized.images,
            mediaRegistry,
            charts: sheetCharts,
          })
        : undefined;
    worksheetParts.push({
      path: `xl/worksheets/sheet${sheetIndex + 1}.xml`,
      xml: serialized.xml,
    });
    if (
      serialized.tableParts.length > 0 ||
      partitionedHyperlinks.externalRelationships.length > 0 ||
      drawing ||
      sheetPivots.length > 0 ||
      noteIndex
    ) {
      worksheetParts.push({
        path: `xl/worksheets/_rels/sheet${sheetIndex + 1}.xml.rels`,
        xml: writeWorksheetObjectRelationshipsXml({
          tableParts: serialized.tableParts,
          hyperlinks: partitionedHyperlinks.externalRelationships,
          drawing,
          pivots: sheetPivots,
          noteIndex,
        }),
      });
      tableParts.push(
        ...serialized.tableParts.map((part) => ({
          path: part.path,
          xml: tableRefs ? tableRefs.xml(part.xml) : part.xml,
        })),
      );
    }
    if (drawing) {
      drawingIndex += 1;
      pictureIndex += serialized.images.length;
      drawingParts.push(
        { path: drawing.path, xml: drawing.xml },
        { path: drawing.relsPath, xml: drawing.relationshipsXml },
      );
      binaryParts.push(
        ...drawing.mediaParts.map((part) => ({
          path: part.path,
          data: part.data,
          mediaType: part.mediaType,
        })),
      );
    }
    tableIndex += serialized.tableParts.length;
  });

  // Notes are written once every sheet is done, so each comments part lists all the authors.
  const shapeBlocks = createVmlShapeBlocks();
  const noteParts: WorkbookXmlPart[] = sheetNotes.flatMap((notes, index) => {
    const written = writeNoteParts(notes, noteAuthors.names(), shapeBlocks.allocate(notes.length));
    return [
      { path: `xl/comments${index + 1}.xml`, xml: written.commentsXml },
      { path: `xl/drawings/vmlDrawing${index + 1}.vml`, xml: written.vmlXml },
    ];
  });

  const definedNames = plan.sheets.flatMap((sheet, sheetIndex) => {
    const { tables: positionedTables, blocks: positionedBlocks } = sheetLayouts[sheetIndex]!;
    const printArea = buildPrintAreaDefinedName({
      sheetIndex,
      worksheetName: sheetNames[sheetIndex]!,
      print: sheet.print,
      targets: printTargets(positionedTables, (table) => table.id, positionedBlocks),
    });
    const printTitles = buildPrintTitlesDefinedName({
      sheetIndex,
      worksheetName: sheetNames[sheetIndex]!,
      print: sheet.print,
      positionedTables,
      positionedBlocks,
    });
    return [printArea, printTitles].filter((name) => name !== undefined);
  });
  const workbookSheets: WorkbookSheetEntry[] = plan.sheets.map((sheet, sheetIndex) => ({
    name: sheetNames[sheetIndex]!,
    state: sheet.state,
  }));
  if (lookupLists.hasLists()) {
    const lookupSheetName = sheetNames[plan.sheets.length]!;
    workbookSheets.push({ name: lookupSheetName, state: "veryHidden" });
    definedNames.push(...lookupLists.definedNames(lookupSheetName));
    worksheetParts.push({
      path: `xl/worksheets/sheet${plan.sheets.length + 1}.xml`,
      xml: lookupLists.worksheetXml(plan.textOverflow),
    });
  }

  const featurePropertyBagParts: WorkbookXmlPart[] = styles.hasFeaturePropertyBag()
    ? [
        {
          path: FEATURE_PROPERTY_BAG_PATH,
          xml: writeFeaturePropertyBagXml(),
        },
      ]
    : [];

  return {
    parts: [
      {
        path: "xl/workbook.xml",
        xml: writeWorkbookXml({
          sheets: workbookSheets,
          protection: plan.protection,
          definedNames,
          pivotCount,
        }),
      },
      {
        path: "xl/styles.xml",
        xml: styles.toXml(),
      },
      {
        path: "xl/sharedStrings.xml",
        xml: writeSharedStringsXml(sharedStrings),
      },
      ...featurePropertyBagParts,
      ...worksheetParts,
      ...tableParts,
      ...drawingParts,
      ...chartParts,
      ...pivotParts,
      ...noteParts,
    ],
    binaryParts,
  };
}

function writeWorksheetObjectRelationshipsXml(params: {
  tableParts: import("./table").WorksheetTablePart[];
  hyperlinks: Array<{ relId: string; target: string }>;
  drawing?: WorksheetDrawingPart;
  pivots?: Array<{ relId: string; target: string }>;
  noteIndex?: number;
}) {
  if (
    params.hyperlinks.length === 0 &&
    !params.drawing &&
    !params.pivots?.length &&
    !params.noteIndex
  ) {
    return writeWorksheetRelationshipsXml(params.tableParts);
  }

  return xmlDocument(
    "Relationships",
    {
      xmlns: "http://schemas.openxmlformats.org/package/2006/relationships",
    },
    [
      ...params.tableParts.map((part) =>
        xmlSelfClosing("Relationship", {
          Id: part.relId,
          Type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/table",
          Target: `../tables/${part.path.split("/").pop()}`,
        }),
      ),
      ...(params.drawing
        ? [
            writeWorksheetDrawingRelationship({
              relId: params.drawing.relId,
              drawingPath: params.drawing.path,
            }),
          ]
        : []),
      ...(params.pivots ?? []).map((pivot) =>
        xmlSelfClosing("Relationship", {
          Id: pivot.relId,
          Type: PIVOT_TABLE_RELATIONSHIP,
          Target: pivot.target,
        }),
      ),
      ...params.hyperlinks.map((hyperlink) =>
        xmlSelfClosing("Relationship", {
          Id: hyperlink.relId,
          Type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink",
          Target: hyperlink.target,
          TargetMode: "External",
        }),
      ),
      ...(params.noteIndex ? writeNoteRelationships(params.noteIndex) : []),
    ],
  );
}
