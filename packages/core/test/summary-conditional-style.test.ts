import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream } from "../src";
import { streamWorkbookBytes } from "./support/ooxml-order";
import { readWorkbookEntry, unzipWorkbookEntries } from "./support/xlsx";

const schema = createExcelSchema<{ tier: string; amount: number }>()
  .column("tier", {
    header: "Tier",
    accessor: "tier",
    summary: (summary) => [
      summary.cell({
        init: () => "Tier A1",
        step: (label: string) => label,
        finalize: (label: string) => label,
        conditionalStyle: (conditional) =>
          conditional.when(({ cell }) => cell.current().eq("Tier A1"), {
            fill: { color: { rgb: "FEE2E2" } },
          }),
      }),
    ],
  })
  .column("amount", { header: "Amount", accessor: "amount" })
  .build();

const rows = [
  { tier: "x", amount: 1 },
  { tier: "y", amount: 2 },
];

describe("summary conditional styles", () => {
  it("points the rule at the summary cell and leaves 'A1' inside text alone", async () => {
    const buffered = createWorkbook().sheet("S").table("t", { schema, rows }).toUint8ArraySync();
    const stream = createWorkbookStream({ tempStorage: "memory" });
    const table = await stream.sheet("S").table("t", { schema });
    await table.commit({ rows });

    for (const bytes of [buffered, await streamWorkbookBytes(stream)]) {
      const sheet = readWorkbookEntry(unzipWorkbookEntries(bytes), "xl/worksheets/sheet1.xml");
      expect(sheet).toContain('sqref="A4"');
      expect(sheet).toContain("<formula>(A4=&quot;Tier A1&quot;)</formula>");
    }
  });
});
