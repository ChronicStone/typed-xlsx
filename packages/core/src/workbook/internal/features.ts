// Optional parts of the buffered builder. `typed-xlsx` passes all of them to `createWorkbook()`;
// `typed-xlsx/core` passes none, so a bundle that imports it leaves their code out. They are passed
// as values rather than registered when a module loads: with `"sideEffects": false`, a bundler may
// skip a module's top-level code, and a registration there could silently disappear.
import type { createChartRefs } from "../../chart/refs";
import type { writeChartXml } from "../../ooxml/chart";
import type { writePivotTableRelationshipsXml } from "../../ooxml/pivot";
import type {
  buildWorksheetSparklineGroups,
  writeWorksheetSparklines,
} from "../../sparkline/runtime";
import type { resolveBufferedWorkbookObjects } from "./charts";
import type { mergePivotExtras } from "./pivots";

export interface BufferedFeatures {
  /** Charts and pivot tables, resolved together. */
  charts?: {
    createRefs: typeof createChartRefs;
    resolveObjects: typeof resolveBufferedWorkbookObjects;
    mergePivotExtras: typeof mergePivotExtras;
    writeChartXml: typeof writeChartXml;
    writePivotTableRelationshipsXml: typeof writePivotTableRelationshipsXml;
  };
  sparklines?: {
    buildGroups: typeof buildWorksheetSparklineGroups;
    write: typeof writeWorksheetSparklines;
  };
}

export function missingCoreFeature(what: string): never {
  throw new Error(
    `${what} are not part of "typed-xlsx/core". Import createWorkbook from "typed-xlsx" to use them.`,
  );
}
