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

const schema = createExcelSchema<Order, Context>()
  .column("plain", { accessor: (row) => row.amount })
  .column("destructured", { accessor: ({ row, ctx }) => row.amount * ctx.fx })
  .column("fields", { accessor: ({ amount, ctx }) => amount + ctx.fx })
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

describe("function accessors", () => {
  it("accept the row, the destructured { row, ctx } form and row fields (buffered)", () => {
    const bytes = createWorkbook()
      .sheet("Orders")
      .table("orders", { schema, rows, context: { fx: 2 } })
      .toUint8Array();
    expect(readSecondRow(bytes)).toEqual(["20", "40", "22", "18", "flagged"]);
  });

  it("accept the row, the destructured { row, ctx } form and row fields (stream)", async () => {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const table = await workbook.sheet("Orders").table("orders", { schema, context: { fx: 2 } });
    await table.commit({ rows });
    const sink = new MemoryWorkbookSink();
    await workbook.pipeTo(
      new WritableStream({ write: (chunk) => sink.write(chunk), close: () => sink.close() }),
    );
    expect(readSecondRow(sink.toUint8Array())).toEqual(["20", "40", "22", "18", "flagged"]);
  });
});

describe("resolveAccessor", () => {
  const row = { amount: 3, row: "own field" };
  const ctx = { fx: 2 };

  it.each([
    ["arrow without parentheses", (r: any) => r.amount, 3],
    ["arrow whose body destructures", (r: any) => [r].map(({ amount }) => amount)[0], 3],
    [
      "function expression",
      function (r: any) {
        return r.amount;
      },
      3,
    ],
    ["destructured arrow", ({ row: r, ctx: c }: any) => r.amount * c.fx, 6],
    ["destructured arrow after a comment", (/* view */ { ctx: c }: any) => c.fx, 2],
    [
      "destructured function",
      function ({ ctx: c }: any) {
        return c.fx;
      },
      2,
    ],
    [
      "destructured method",
      {
        pick({ amount, ctx: c }: any) {
          return amount + c.fx;
        },
      }.pick,
      5,
    ],
    ["no parameter", (...args: any[]) => args[0].ctx.fx, 2],
  ] as const)("handles a %s", (_name, accessor, expected) => {
    expect(Internal.resolveAccessor(row, accessor as never, ctx)).toBe(expected);
  });

  it("gives the row itself to a plain accessor, even when the row has a `row` field", () => {
    expect(Internal.resolveAccessor(row, ((r: any) => r) as never, ctx)).toBe(row);
  });
});

describe("function accessors with reused row objects", () => {
  it("read the current values of a row object that is mutated between commits", async () => {
    const reused = createExcelSchema<{ amount: number }, Context>()
      .column("converted", { accessor: ({ row, ctx }) => row.amount * ctx.fx })
      .build();
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const table = await workbook.sheet("S").table("t", { schema: reused, context: { fx: 2 } });
    const row = { amount: 1 };
    await table.commit({ rows: [row] });
    row.amount = 5;
    await table.commit({ rows: [row] });
    const sink = new MemoryWorkbookSink();
    await workbook.pipeTo(
      new WritableStream({ write: (chunk) => sink.write(chunk), close: () => sink.close() }),
    );
    const xml = unzipWorkbookEntries(sink.toUint8Array()).get("xl/worksheets/sheet1.xml")!;
    expect([...xml.matchAll(/<c r="A\d+"[^>]*><v>(\d+)<\/v>/g)].map((match) => match[1])).toEqual([
      "2",
      "10",
    ]);
  });
});

describe("destructured accessors keep the row's own behaviour", () => {
  class Line {
    #discount = 2;
    constructor(
      readonly qty: number,
      readonly price: number,
    ) {}
    get gross() {
      return this.qty * this.price;
    }
    get net() {
      return this.gross - this.#discount;
    }
    total() {
      return this.gross + 1;
    }
  }

  // A Mongoose-like document: fields live in `_doc` and are exposed by prototype getters.
  // oxlint-disable no-underscore-dangle -- mirrors Mongoose's field name
  function makeDocument(fields: Record<string, number>) {
    const proto = {
      get(this: { _doc: Record<string, number> }, path: string) {
        return this._doc[path];
      },
    };
    for (const key of Object.keys(fields)) {
      Object.defineProperty(proto, key, {
        get(this: { get(path: string): number }) {
          return this.get(key);
        },
      });
    }
    return Object.assign(Object.create(proto), { _doc: fields }) as Record<string, number>;
  }

  const ctx = { fx: 10 };
  const resolve = (row: object, accessor: unknown) =>
    Internal.resolveAccessor(row, accessor as never, ctx);

  it("reads class getters, private fields and prototype methods", () => {
    const line = new Line(3, 4);
    expect(resolve(line, ({ gross }: any) => gross)).toBe(12);
    expect(resolve(line, ({ net, ctx: c }: any) => net * c.fx)).toBe(100);
    expect(resolve(line, ({ row }: any) => row.total())).toBe(13);
    expect(resolve(line, ({ row }: any) => row)).toBe(line);
  });

  it("reads getters of a Mongoose-like document", () => {
    const document = makeDocument({ amount: 7 });
    expect(resolve(document, ({ amount, ctx: c }: any) => amount * c.fx)).toBe(70);
  });

  it("gives `row` and `ctx` priority over fields of the same name", () => {
    const row = { row: "field", ctx: "field", amount: 1 };
    expect(resolve(row, ({ row: r, ctx: c, amount }: any) => [r, c, amount])).toEqual([
      row,
      ctx,
      1,
    ]);
  });

  it("works on frozen rows, including rest destructuring", () => {
    const row = Object.freeze({ amount: 2, row: "field" });
    expect(resolve(row, ({ amount, ctx: c }: any) => amount * c.fx)).toBe(20);
    expect(resolve(row, ({ row: r, ctx: _c, ...rest }: any) => [r, rest])).toEqual([
      row,
      { amount: 2 },
    ]);
  });
});

describe("dot-path and destructured accessors in one schema", () => {
  class Customer {
    constructor(
      readonly city: string,
      readonly address: { zip: string },
    ) {}
    get label() {
      return `${this.city} (${this.address.zip})`;
    }
  }
  type Account = { id: number; customer: Customer };

  const accounts = createExcelSchema<Account, Context>()
    .column("id", { accessor: "id" })
    .column("city", { accessor: "customer.city" })
    .column("zip", { accessor: "customer.address.zip" })
    .column("label", { accessor: ({ customer, ctx }) => `${customer.label} x${ctx.fx}` })
    .column("rowZip", { accessor: ({ row }) => row.customer.address.zip })
    .build();
  const accountRows: Account[] = [
    { id: 1, customer: new Customer("Lyon", { zip: "69001" }) },
    { id: 2, customer: new Customer("Nice", { zip: "06000" }) },
  ];
  const expected = ["2", "Nice", "06000", "Nice (06000) x3", "06000"];

  it("read the same values (buffered)", () => {
    const bytes = createWorkbook()
      .sheet("Accounts")
      .table("accounts", { schema: accounts, rows: accountRows, context: { fx: 3 } })
      .toUint8Array();
    expect(readSecondRow(bytes)).toEqual(expected);
  });

  it("read the same values (stream)", async () => {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const table = await workbook
      .sheet("Accounts")
      .table("accounts", { schema: accounts, context: { fx: 3 } });
    await table.commit({ rows: accountRows });
    const sink = new MemoryWorkbookSink();
    await workbook.pipeTo(
      new WritableStream({ write: (chunk) => sink.write(chunk), close: () => sink.close() }),
    );
    expect(readSecondRow(sink.toUint8Array())).toEqual(expected);
  });
});

describe("accessors that read `.row` or `.ctx` without destructuring", () => {
  type Line = { price: number; qty: number };
  const ctx = { rate: 1.5 };
  const line: Line = { price: 10, qty: 2 };
  const resolve = (row: object, accessor: unknown) =>
    Internal.resolveAccessor(row, accessor as never, ctx);

  it.each([
    ["c.ctx", (c: any) => c.price * c.ctx.rate, 15],
    ["c.row", (c: any) => c.row.qty, 2],
    ["c?.ctx", (c: any) => c?.ctx?.rate, 1.5],
    ['c["ctx"]', (c: any) => c["ctx"].rate, 1.5],
    ["c['row']", (c: any) => c["row"].price, 10],
    [
      "const { ctx } = c in the body",
      (c: any) => {
        const { ctx: options } = c;
        return c.price * options.rate;
      },
      15,
    ],
    [
      "function (c) { … }",
      function (c: any) {
        return c.ctx.rate;
      },
      1.5,
    ],
    ["one-letter parameter", (x: any) => x.row.price + x.ctx.rate, 11.5],
    ["$ parameter", ($: any) => $.ctx.rate, 1.5],
    ["$-suffixed parameter", (row$: any) => row$.ctx.rate, 1.5],
    ["transpiled destructuring", (_ref: any) => _ref.row.price * _ref.ctx.rate, 15],
  ] as const)("passes the view to %s", (_name, accessor, expected) => {
    expect(resolve(line, accessor)).toBe(expected);
  });

  it("passes the view to an async accessor", async () => {
    await expect(resolve(line, async (c: any) => c.ctx.rate)).resolves.toBe(1.5);
  });

  it("passes the view to a typed helper used as the accessor", () => {
    const helper = (input: { row: Line; ctx: typeof ctx }) => input.row.price * input.ctx.rate;
    expect(resolve(line, helper)).toBe(15);
  });

  it("passes the row itself to a bound one-parameter function, as 5.3.0 did", () => {
    // Its source cannot be read; 5.3.0 gave a single-parameter accessor the row.
    const order = new Order(10, 1);
    const bound = function (this: { k: number }, o: Order) {
      return this.k === 2 ? o : undefined;
    }.bind({ k: 2 });
    expect(resolve(order, bound)).toBe(order);
  });

  it("passes the view and the context to a bound function of other arity, as 5.3.0 did", () => {
    const bound = function (this: { k: number }, c: any, context: any) {
      return c.ctx.rate * this.k + context.rate;
    }.bind({ k: 2 });
    expect(resolve(line, bound)).toBe(4.5);
  });

  it("passes no second argument to a one-parameter accessor with a default", () => {
    expect(resolve(line, (r: any, sep = "-") => `${r.price}${sep}`)).toBe("10-");
  });

  it("ignores `.ctx` and `.row` inside strings and comments", () => {
    const order = new Order(10, 1);
    expect(resolve(order, (r: any) => ("r.ctx" ? r : 0))).toBe(order);
    expect(resolve(order, (r: any) => ('r["row"]' ? r : 0))).toBe(order);
    expect(resolve(order, (r: any) => (`r.row ${r.net}` ? r : 0))).toBe(order);
    // A read inside a template string's expression is still seen.
    expect(resolve(line, (c: any) => `${c.ctx.rate}`)).toBe("1.5");
  });

  it("passes the row itself and the context to (row, ctx) =>", () => {
    let received: unknown;
    const value = resolve(line, (row: any, context: any) => {
      received = row;
      return row.price * context.rate;
    });
    expect(value).toBe(15);
    expect(received).toBe(line);
  });

  it("passes the context as the second argument to accessors that declare one", () => {
    expect(resolve(line, (_row: any, context: any) => context)).toBe(ctx);
    expect(resolve(line, ({ price }: any, context: any) => price * context.rate)).toBe(15);
  });

  it("lets a row's own `ctx` or `row` field win when the accessor does not destructure", () => {
    const row = { ctx: { id: "own" }, row: "own row" };
    expect(resolve(row, (o: any) => o.ctx.id)).toBe("own");
    expect(resolve(row, (o: any) => o.row)).toBe("own row");
  });

  it("keeps the row itself for accessors that do not read `.row` or `.ctx`", () => {
    const order = new Order(10, 1);
    expect(resolve(order, (o: any) => o)).toBe(order);
    expect(resolve(order, (o: any) => o.net)).toBe(9);
    expect(resolve(order, (o: any) => o.rowCount ?? o.ctxt ?? "none")).toBe("none");
  });

  it("writes c.ctx and (row, ctx) values in both writers", async () => {
    const lines = createExcelSchema<Line, typeof ctx>()
      .column("dot", { accessor: (c) => c.price * c.ctx.rate })
      .column("pair", { accessor: (row, context) => row.qty * context.rate })
      .column("rowRead", { accessor: (c) => c.row.qty })
      .build();
    const buffered = createWorkbook()
      .sheet("S")
      .table("t", { schema: lines, rows: [line], context: ctx })
      .toUint8Array();
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const table = await workbook.sheet("S").table("t", { schema: lines, context: ctx });
    await table.commit({ rows: [line] });
    const sink = new MemoryWorkbookSink();
    await workbook.pipeTo(
      new WritableStream({ write: (chunk) => sink.write(chunk), close: () => sink.close() }),
    );
    for (const bytes of [buffered, sink.toUint8Array()]) {
      const xml = unzipWorkbookEntries(bytes).get("xl/worksheets/sheet1.xml")!;
      expect([...xml.matchAll(/<c r="[A-C]2"[^>]*><v>([^<]*)<\/v>/g)].map((m) => m[1])).toEqual([
        "15",
        "3",
        "2",
      ]);
    }
  });
});
