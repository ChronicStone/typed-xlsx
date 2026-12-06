import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream } from "../src";
import { unzipWorkbookEntries } from "./support/xlsx";
import { streamWorkbookBytes } from "./support/ooxml-order";

// A summary reducer's step() receives the table context, like finalize() and accessors do, so a
// subtotal can weight each record by a value that is not on the row.

type Deal = { owner: string; stage: "Won" | "Open"; amount: number };
type Ctx = { probability: Record<Deal["stage"], number> };

const deals: Deal[] = [
  { owner: "Ana", stage: "Won", amount: 100 },
  { owner: "Ana", stage: "Open", amount: 200 },
  { owner: "Ben", stage: "Open", amount: 400 },
];
const context: Ctx = { probability: { Won: 1, Open: 0.5 } };

const seen: unknown[] = [];

const schema = createExcelSchema<Deal, Ctx>()
  .column("owner", { accessor: "owner", summary: (s) => [s.label("Total")] })
  .column("weighted", {
    accessor: (row, ctx) => row.amount * ctx.probability[row.stage],
    summary: (s) => [
      s.cell({
        init: () => 0,
        step: (sum, row, _rowIndex, { ctx }) => {
          seen.push(ctx);
          return sum + row.amount * ctx.probability[row.stage];
        },
        finalize: (sum) => sum,
      }),
    ],
  })
  .build();

/** Stored values of column B, by row number. */
function columnB(bytes: Uint8Array) {
  const xml = unzipWorkbookEntries(bytes).get("xl/worksheets/sheet1.xml")!;
  return Object.fromEntries(
    [...xml.matchAll(/<c r="B(\d+)"[^>]*>(?:<f>[^<]*<\/f>)?<v>([^<]*)<\/v><\/c>/g)].map((m) => [
      Number(m[1]),
      Number(m[2]),
    ]),
  );
}

async function streamed(groupBy: boolean) {
  const workbook = createWorkbookStream({ tempStorage: "memory" });
  const table = await workbook.sheet("S").table("t", {
    schema,
    context,
    ...(groupBy ? { groupBy: [{ column: "owner", subtotals: true }] } : {}),
  });
  await table.commit({ rows: deals.slice(0, 2) });
  await table.commit({ rows: deals.slice(2) });
  return streamWorkbookBytes(workbook);
}

function buffered(groupBy: boolean) {
  return createWorkbook()
    .sheet("S")
    .table("t", {
      schema,
      rows: deals,
      context,
      ...(groupBy ? { groupBy: [{ column: "owner", subtotals: true }] } : {}),
    })
    .toUint8ArraySync();
}

describe.each([
  ["buffered", async (groupBy: boolean) => buffered(groupBy)],
  ["stream", streamed],
] as const)("summary.cell step() receives ctx (%s)", (_, build) => {
  it("weights the grand total by the context", async () => {
    seen.length = 0;
    const values = columnB(await build(false));
    // Header on row 1, three records, the summary row on 5: 100 + 100 + 200.
    expect(values[5]).toBe(400);
    expect(seen.length).toBe(3);
    expect(seen.every((ctx) => ctx === context)).toBe(true);
  });

  it("weights each group's subtotal by the context", async () => {
    seen.length = 0;
    const values = Object.values(columnB(await build(true)));
    // Ana: 100 + 100, Ben: 200, grand total 400.
    expect(values).toContain(200);
    expect(values.at(-1)).toBe(400);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((ctx) => ctx === context)).toBe(true);
  });
});
