import { createChartRefs } from "../../chart/refs";
import { writeChartXml } from "../../ooxml/chart";
import { writePivotTableRelationshipsXml } from "../../ooxml/pivot";
import { buildWorksheetSparklineGroups, writeWorksheetSparklines } from "../../sparkline/runtime";
import { resolveBufferedWorkbookObjects } from "./charts";
import type { BufferedFeatures } from "./features";
import { mergePivotExtras } from "./pivots";

/** Every optional feature, as `createWorkbook()` from `typed-xlsx` uses them. */
export const fullBufferedFeatures: BufferedFeatures = {
  charts: {
    createRefs: createChartRefs,
    resolveObjects: resolveBufferedWorkbookObjects,
    mergePivotExtras,
    writeChartXml,
    writePivotTableRelationshipsXml,
  },
  sparklines: {
    buildGroups: buildWorksheetSparklineGroups,
    write: writeWorksheetSparklines,
  },
};
