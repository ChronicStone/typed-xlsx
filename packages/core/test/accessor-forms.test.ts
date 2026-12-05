import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream } from "../src";
import * as Internal from "../src/index-internal";
import { MemoryWorkbookSink } from "./helpers";
import { unzipWorkbookEntries } from "./support/xlsx";

class Order {
  #discount: number;
  constructor(
    readonly amount: number,
    discount: number,
  ) {
    this.#discount = discount;
  }
  get net() {
    return this.amount - this.#discount;
  }
}

type Context = { fx: number };
const notes = new WeakMap<Order, string>();
const double = (row: Order, ctx: Context) => row.amount * ctx.fx;

const schema = createExcelSchema<Order, Context>()
  .column("plain", { accessor: (row) => row.amount })
  .column("withContext", { accessor: (row, ctx) => row.amount * ctx.fx })
  .column("helper", { accessor: double })
  .column("classGetter", { accessor: (row) => row.net })
  .column("identity", { accessor: (row) => notes.get(row) ?? "none" })
  .build();

const rows = [new Order(10, 1), new Order(20, 2)];
notes.set(rows[1]!, "flagged");

function cellValues(xml: string, shared: string[]) {
  return [...xml.matchAll(/<c r="[A-E]3"([^>]*)>(.*?)<\/c>/g)].map(([, attributes, body]) => {
    const text = /<v>([^<]*)<\/v>|<t[^>]*>([^<]*)<\/t>/.exec(body!)!;
    return attributes!.includes('t="s"') ? shared[Number(text[1])] : (text[1] ?? text[2]);
  });
}

function readSecondRow(bytes: Uint8Array) {
  const entries = unzipWorkbookEntries(bytes);
  const shared = [...(entries.get("xl/sharedStrings.xml") ?? "").matchAll(/<t>([^<]*)<\/t>/g)].map(
    (match) => match[1]!,
  );
  return cellValues(entries.get("xl/worksheets/sheet1.xml")!, shared);
}

async function streamBytes(
  write: (workbook: ReturnType<typeof createWorkbookStream>) => Promise<void>,
) {
  const workbook = createWorkbookStream({ tempStorage: "memory" });
  await write(workbook);
  const sink = new MemoryWorkbookSink();
  await workbook.pipeTo(
    new WritableStream({ write: (chunk) => sink.write(chunk), close: () => sink.close() }),
  );
  return sink.toUint8Array();
}

describe("function accessors", () => {
  it("receive the row object and the context (buffered)", () => {
    const bytes = createWorkbook()
      .sheet("Orders")
      .table("orders", { schema, rows, context: { fx: 2 } })
      .toUint8ArraySync();
    expect(readSecondRow(bytes)).toEqual(["20", "40", "40", "18", "flagged"]);
  });

  it("receive the row object and the context (stream)", async () => {
    const bytes = await streamBytes(async (workbook) => {
      const table = await workbook.sheet("Orders").table("orders", { schema, context: { fx: 2 } });
      await table.commit({ rows });
    });
    expect(readSecondRow(bytes)).toEqual(["20", "40", "40", "18", "flagged"]);
  });
});

describe("resolveAccessor", () => {
  const ctx = { fx: 2 };

  it("calls the function with the row itself and the context, whatever its source", () => {
    const row = { amount: 3, row: "own field", ctx: "own field" };
    const seen: unknown[][] = [];
    const accessors = [
      (r: any, c: any) => (seen.push([r, c]), 0),
      function (r: any, c: any) {
        seen.push([r, c]);
        return 0;
      },
      // Formerly misread by source detection: a regex literal, a shadowed name, a rest parameter.
      (r: any, c: any) => (/r\.ctx/.test("x") ? 0 : (seen.push([r, c]), 0)),
      (r: any, c: any) => [r].map((r2) => (seen.push([r2, c]), 0))[0],
      (...args: any[]) => (seen.push(args), 0),
    ];
    for (const accessor of accessors) Internal.resolveAccessor(row, accessor as never, ctx);
    expect(seen).toHaveLength(accessors.length);
    for (const [r, c] of seen) {
      expect(r).toBe(row);
      expect(c).toBe(ctx);
    }
  });

  it("keeps a row's own `row` and `ctx` fields", () => {
    const row = { row: 1, ctx: 2 };
    expect(Internal.resolveAccessor(row, ((r: typeof row) => r.row + r.ctx) as never, ctx)).toBe(3);
  });

  it("passes an undefined context when the table has none", () => {
    expect(Internal.resolveAccessor({ a: 1 }, ((_r: unknown, c: unknown) => c) as never)).toBe(
      undefined,
    );
  });

  it("reads a dot path", () => {
    expect(Internal.resolveAccessor({ a: { b: 4 } }, "a.b" as never)).toBe(4);
  });
});

describe("function accessors with reused row objects", () => {
  it("read the current values of a row object that is mutated between commits", async () => {
    const reused = createExcelSchema<{ amount: number }, Context>()
      .column("converted", { accessor: (row, ctx) => row.amount * ctx.fx })
      .build();
    const row = { amount: 1 };
    const bytes = await streamBytes(async (workbook) => {
      const table = await workbook.sheet("S").table("t", { schema: reused, context: { fx: 2 } });
      await table.commit({ rows: [row] });
      row.amount = 5;
      await table.commit({ rows: [row] });
    });
    const xml = unzipWorkbookEntries(bytes).get("xl/worksheets/sheet1.xml")!;
    expect([...xml.matchAll(/<c r="A\d+"[^>]*><v>(\d+)<\/v>/g)].map((match) => match[1])).toEqual([
      "2",
      "10",
    ]);
  });
});

describe("function accessor types", () => {
  it("type the row and the context from the schema", () => {
    createExcelSchema<Order, Context>()
      .column("a", {
        accessor: (row, ctx) => {
          const amount: number = row.amount;
          const fx: number = ctx.fx;
          return amount * fx;
        },
      })
      // @ts-expect-error The first argument is the row, which has no `ctx` field.
      .column("b", { accessor: ({ ctx }) => ctx })
      .build();
    expect(true).toBe(true);
  });
});
