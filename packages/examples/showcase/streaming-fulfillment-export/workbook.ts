import { createWorkbook } from "typed-xlsx";
import { createFulfillmentRows } from "./data";
import { fulfillmentExportSchema } from "./schema";

export function buildStreamingFulfillmentPreviewWorkbook() {
  const workbook = createWorkbook();

  workbook
    .sheet("Fulfillment Preview", {
      freezePane: { rows: 1 },
    })
    .table("preview", {
      rows: createFulfillmentRows(4),
      schema: fulfillmentExportSchema,
      defaults: {
        header: { preset: "header.inverse", style: { fill: { color: "164E63" } } },
        summary: { preset: "summary.subtle", style: { fill: { color: "CFFAFE" } } },
        cells: {
          locked: { style: { fill: { color: "ECFEFF" } } },
        },
      },
    });

  return workbook.toUint8Array();
}

export const buildArtifact = buildStreamingFulfillmentPreviewWorkbook;
