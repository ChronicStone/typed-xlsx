import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream } from "../src";
import { expectWorkbookXmlToBeWellFormed, unzipWorkbookEntries } from "./support/xlsx";
import { expectWorksheetChildOrder, streamWorkbookBytes } from "./support/ooxml-order";
import { libreOfficeCsvRows, SOFFICE } from "./support/libreoffice";

// Cross-table formulas (`.uses()`, `tables`) next to the other 6.0 features: grouped rows, column
// placement, blocks, sheet `place`, print areas, charts, row rules and numeric text. Each was built
// on its own branch.

type Order = { region: string; customer: string; postcode: string; qty: number; price: number };

// Sorted by region, as a stream needs them.
const orderRows: Order[] = [
  { region: "North", customer: "Acme", postcode: "01000", qty: 2, price: 10 },
  { region: "North", customer: "Cid", postcode: "02000", qty: 1, price: 7 },
  { region: "South", customer: "Beta", postcode: "03000", qty: 5, price: 3 },
];

// Declared: customer, postcode, qty, price, total, region. Shown: region (A), customer (B),
// total (C), postcode (D), qty (E), price (F).
const orders = createExcelSchema<Order>()
  .column("customer", { accessor: "customer", summary: (s) => [s.label("Total")] })
  .column("postcode", { accessor: "postcode" })
  .column("qty", { accessor: "qty", summary: (s) => [s.formula("sum")] })
  .column("price", { accessor: "price" })
  .column("total", {
    formula: ({ refs }) => refs.column("qty").mul(refs.column("price")),
    place: { after: "customer" },
    summary: (s) => [s.formula("sum")],
  })
  .column("region", { accessor: "region", place: { before: "customer" } })
  .build();

type Kpi = { label: string };
const kpis = createExcelSchema<Kpi>()
  .uses({ orders })
  .column("label", { accessor: "label" })
  .column("qty", { formula: ({ tables }) => tables.orders.column("qty").sum() })
  .column("average", { formula: ({ tables }) => tables.orders.column("qty").average() })
  .column("smallest", { formula: ({ tables }) => tables.orders.column("qty").min() })
  .column("lines", { formula: ({ tables }) => tables.orders.column("customer").countA() })
  .column("grand", { formula: ({ tables }) => tables.orders.summary("total") })
  .build();

const groupBy = [{ column: "region", subtotals: true }] as const;

/** Each formula cell of a sheet: `ref → formula = stored value`. */
function formulas(entries: Map<string, string>, sheet: string) {
  const xml = entries.get(sheet)!;
  return Object.fromEntries(
    [...xml.matchAll(/<c r="([A-Z]+\d+)"[^>]*><f>([^<]*)<\/f>(?:<v>([^<]*)<\/v>)?/g)].map(
      ([, ref, formula, value]) => [ref!, `${formula!.replaceAll("&apos;", "'")} = ${value}`],
    ),
  );
}

/** Orders (with a header block) on one sheet, the KPIs that read them shown first. */
function bufferedWorkbook() {
  return createWorkbook()
    .sheet("Orders")
    .table("orders", { schema: orders, rows: orderRows, groupBy: [...groupBy] })
    .block("head", ({ refs }) => ({
      place: { above: "orders" },
      title: "Orders",
      kpis: [{ label: "Qty", value: refs.table("orders").column("qty").sum() }],
    }))
    .sheet("Summary", { place: { before: "Orders" } })
    .table("kpis", {
      schema: kpis,
      rows: [{ label: "All" }],
      tables: ({ refs }) => ({ orders: refs.sheet("Orders").table("orders") }),
    })
    .toUint8ArraySync();
}

async function streamedWorkbook() {
  const workbook = createWorkbookStream({ tempStorage: "memory" });
  const sheet = workbook.sheet("Orders");
  const ordersTable = await sheet.table("orders", { schema: orders, groupBy: [...groupBy] });
  sheet.block("head", {
    place: { above: "orders" },
    title: "Orders",
    kpis: [{ label: "Qty", value: ordersTable.column("qty").sum() }],
  });
  const kpiTable = await workbook
    .sheet("Summary", { place: { before: "Orders" } })
    .table("kpis", { schema: kpis, tables: { orders: ordersTable } });
  await ordersTable.commit({ rows: orderRows });
  await kpiTable.commit({ rows: [{ label: "All" }] });
  return streamWorkbookBytes(workbook);
}

// The block takes rows 1 to 4, the gap row 5; the orders header is row 6. Body: North label (7),
// records 8-9, North subtotal (10), South label (11), record 12, South subtotal (13), and the
// grand total (14). Summary comes first, so it is sheet1.xml.
const RECORDS = (column: string) => `'Orders'!$${column}$8:$${column}$9,'Orders'!$${column}$12`;

describe.each([
  ["buffered", async () => bufferedWorkbook()],
  ["stream", streamedWorkbook],
] as const)("tables bound to a grouped table (%s)", (_, build) => {
  it("(g, h, i, j) read record rows on the final columns and rows, and the grand total", async () => {
    const entries = unzipWorkbookEntries(await build());
    expectWorkbookXmlToBeWellFormed(entries);
    expect(entries.get("xl/workbook.xml")).toMatch(
      /<sheets><sheet name="Summary"[^>]*\/><sheet name="Orders"/,
    );
    // Totals 2*10 + 1*7 + 5*3 = 42; qty 8 over 3 records.
    expect(formulas(entries, "xl/worksheets/sheet1.xml")).toEqual({
      B2: `SUM(${RECORDS("E")}) = 8`,
      C2: `AVERAGE(${RECORDS("E")}) = 2.6666666666666665`,
      D2: `MIN(${RECORDS("E")}) = 1`,
      E2: `COUNTA(${RECORDS("B")}) = 3`,
      F2: `'Orders'!$C$14 = 42`,
    });
    const sheet = formulas(entries, "xl/worksheets/sheet2.xml");
    // The block's KPI reads the same records.
    expect(sheet.A4).toBe(`SUM(${RECORDS("E")}) = 8`);
    expect(sheet.C14).toBe("SUBTOTAL(9,C7:C13) = 42");
  });
});

describe.skipIf(!SOFFICE)(
  "grouped table read by another table, recalculated by LibreOffice",
  () => {
    it("computes the values typed-xlsx stores", { timeout: 120_000 }, () => {
      // The first sheet, Summary: label, qty, average, min, lines, grand total.
      const [, values] = libreOfficeCsvRows(bufferedWorkbook());
      // label, qty, average, min, lines, grand total. The average's decimal mark follows the locale.
      expect(values!.join(",")).toMatch(/^All,8,"?2[.,]6666+7"?,1,3,42$/);
    });
  },
);

describe("(g) reads of a grouped table that Excel cannot keep to its records", () => {
  type Reader = { customer: string };
  const reader = () =>
    createExcelSchema<Reader>().uses({ orders }).column("customer", { accessor: "customer" });
  const build = (schema: ReturnType<ReturnType<typeof reader>["build"]>) =>
    createWorkbook()
      .sheet("O")
      .table("orders", { schema: orders, rows: orderRows, groupBy: [...groupBy] })
      .table("reader", {
        schema,
        rows: [{ customer: "Acme" }],
        tables: ({ refs }) => ({ orders: refs.table("orders") }),
      })
      .toUint8ArraySync();
  const cases = {
    "countIf()": () =>
      reader()
        .column("x", { formula: ({ tables }) => tables.orders.column("customer").countIf("Acme") })
        .build(),
    "sumIf()": () =>
      reader()
        .column("x", {
          formula: ({ tables, refs }) =>
            tables.orders.column("qty").sumIf({ where: "customer", is: refs.column("customer") }),
        })
        .build(),
    "lookup()": () =>
      reader()
        .column("x", {
          formula: ({ tables, refs }) =>
            tables.orders.lookup({ where: "customer", is: refs.column("customer"), take: "qty" }),
        })
        .build(),
    "countBlank()": () =>
      reader()
        .column("x", { formula: ({ tables }) => tables.orders.column("customer").countBlank() })
        .build(),
    "a validation list": () =>
      createExcelSchema<Reader>()
        .uses({ orders })
        .column("customer", {
          accessor: "customer",
          validation: (v, { tables }) => v.list(tables.orders.column("customer")),
        })
        .build(),
  };

  it.each(Object.keys(cases) as Array<keyof typeof cases>)(
    "%s throws, naming the grouped table",
    (call) => {
      const schema = cases[call]() as unknown as Parameters<typeof build>[0];
      expect(() => build(schema)).toThrow(`${call} reads tables.orders.column(`);
      expect(() => build(schema)).toThrow(
        "but table 'orders' on sheet 'O' groups its rows (groupBy)",
      );
    },
  );
});

describe("(i) a block above a table that reads another", () => {
  it("pushes the reader down without moving the ranges it reads", () => {
    type Rate = { code: string; rate: number };
    const rates = createExcelSchema<Rate>()
      .column("code", { accessor: "code" })
      .column("rate", { accessor: "rate" })
      .build();
    type Line = { code: string; amount: number };
    const lines = createExcelSchema<Line>()
      .uses({ rates })
      .column("code", { accessor: "code" })
      .column("amount", { accessor: "amount", summary: (s) => [s.formula("sum")] })
      .column("converted", {
        formula: ({ refs, tables }) =>
          refs
            .column("amount")
            .mul(tables.rates.lookup({ where: "code", is: refs.column("code"), take: "rate" })),
      })
      .build();
    const entries = unzipWorkbookEntries(
      createWorkbook()
        .sheet("Rates")
        .table("rates", {
          schema: rates,
          rows: [
            { code: "USD", rate: 0.9 },
            { code: "GBP", rate: 1.2 },
          ],
        })
        .block("note", () => ({ place: { above: "rates" }, title: "Rates" }))
        .sheet("Lines")
        .table("lines", {
          schema: lines,
          rows: [{ code: "GBP", amount: 10 }],
          tables: ({ refs }) => ({ rates: refs.sheet("Rates").table("rates") }),
        })
        .block("head", ({ refs }) => ({
          place: { above: "lines" },
          title: "Lines",
          kpis: [{ label: "Amount", value: refs.table("lines").column("amount").sum() }],
        }))
        .toUint8ArraySync(),
    );
    // Rates: block row 1, gap row 2, header row 3, data rows 4-5. Lines: block rows 1-4,
    // header row 6, data row 7.
    const lineFormulas = formulas(entries, "xl/worksheets/sheet2.xml");
    expect(lineFormulas.C7).toBe(
      "(B7*INDEX('Rates'!$B$4:$B$5,MATCH(A7,'Rates'!$A$4:$A$5,0))) = 12",
    );
    expect(lineFormulas.A4).toBe("SUM('Lines'!$B$7) = 10");
  });
});

describe("(j) sheet `place` with names Excel changes", () => {
  it("writes every reference with the final sheet name", () => {
    type Sale = { month: string; revenue: number };
    const sales = createExcelSchema<Sale>()
      .column("month", { accessor: "month" })
      .column("revenue", { accessor: "revenue", summary: (s) => [s.formula("sum")] })
      .build();
    const summary = createExcelSchema<Kpi>()
      .uses({ sales })
      .column("label", { accessor: "label" })
      .column("total", { formula: ({ tables }) => tables.sales.column("revenue").sum() })
      .build();
    // `/` is not allowed in a sheet name, and the name is cut to 31 characters.
    const long = "Sales/2026 by month, every region and channel";
    const entries = unzipWorkbookEntries(
      createWorkbook()
        .sheet(long, { print: { area: ["head", "sales"] } })
        .table("sales", {
          schema: sales,
          rows: [
            { month: "Jan", revenue: 10 },
            { month: "Feb", revenue: 20 },
          ],
        })
        .block("head", ({ refs }) => ({
          place: { above: "sales" },
          title: "Sales",
          kpis: [{ label: "Revenue", value: refs.table("sales").column("revenue").sum() }],
        }))
        .sheet("Summary", { place: { before: long }, print: { area: ["summary"] } })
        .table("summary", {
          schema: summary,
          rows: [{ label: "All" }],
          tables: ({ refs }) => ({ sales: refs.sheet(long).table("sales") }),
        })
        .chart("trend", ({ refs }) => ({
          marks: [refs.sheet(long).table("sales").bar({ x: "month", y: "revenue" })],
        }))
        .toUint8ArraySync(),
    );
    const workbook = entries.get("xl/workbook.xml")!;
    const finalName = /<sheet name="([^"]+)" sheetId="2"/.exec(workbook)![1]!;
    expect(finalName).toHaveLength(31);
    expect(finalName).not.toContain("/");
    expect(workbook).toMatch(/<sheets><sheet name="Summary"[^>]*\/><sheet name="/);
    const quoted = `'${finalName}'`;
    expect(workbook).toContain(
      `<definedName name="_xlnm.Print_Area" localSheetId="0">&apos;Summary&apos;!$A$1:$B$2</definedName>`,
    );
    expect(workbook).toContain(
      `<definedName name="_xlnm.Print_Area" localSheetId="1">${quoted.replaceAll("'", "&apos;")}!$A$1:$B$9</definedName>`,
    );
    expect(formulas(entries, "xl/worksheets/sheet1.xml").B2).toBe(`SUM(${quoted}!$B$7:$B$8) = 30`);
    expect(formulas(entries, "xl/worksheets/sheet2.xml").A4).toBe(`SUM(${quoted}!$B$7:$B$8) = 30`);
    const chart = [...entries.entries()].find(([path]) => path.startsWith("xl/charts/chart"))![1];
    expect(chart).toContain(`<c:f>${quoted.replaceAll("'", "&apos;")}!$B$7:$B$8</c:f>`);
  });
});

describe("(k) a table-fed list, a row rule and numeric text on one column", () => {
  it("writes the list, the row rule and the ignored error on the same records", () => {
    type Code = { postcode: string };
    const codes = createExcelSchema<Code>({ mode: "excel-table" })
      .column("postcode", { accessor: "postcode" })
      .build();
    type Delivery = { postcode: string; qty: number };
    const deliveries = createExcelSchema<Delivery>()
      .uses({ codes })
      .column("postcode", {
        accessor: "postcode",
        validation: (v, { tables }) =>
          v.list(tables.codes.column("postcode")).error({ style: "warning" }),
      })
      .column("qty", { accessor: "qty" })
      .rows({
        conditionalStyle: (c) =>
          c.when(({ refs }) => refs.column("postcode").eq("01000"), { font: { bold: true } }),
      })
      .build();
    const entries = unzipWorkbookEntries(
      createWorkbook()
        .sheet("Codes")
        .table("codes", { schema: codes, rows: [{ postcode: "01000" }, { postcode: "02000" }] })
        .sheet("Deliveries")
        .table("deliveries", {
          schema: deliveries,
          rows: [
            { postcode: "01000", qty: 1 },
            { postcode: "02000", qty: 2 },
          ],
          tables: ({ refs }) => ({ codes: refs.sheet("Codes").table("codes") }),
        })
        .toUint8ArraySync(),
    );
    const xml = entries.get("xl/worksheets/sheet2.xml")!;
    expectWorksheetChildOrder(xml);
    expect(xml).toContain(
      '<conditionalFormatting sqref="A2:B3"><cfRule type="expression" dxfId="0" priority="1"><formula>($A2=&quot;01000&quot;)</formula>',
    );
    expect(xml).toMatch(
      /<dataValidation sqref="A2:A3" type="list"[^>]*errorStyle="warning"[^>]*><formula1>&apos;Codes&apos;!\$A\$2:\$A\$3<\/formula1>/,
    );
    expect(xml).toContain('<ignoredError sqref="A2:A3" numberStoredAsText="1"/>');
    // The codes table itself holds numeric text too.
    expect(entries.get("xl/worksheets/sheet1.xml")).toContain(
      '<ignoredError sqref="A2:A3" numberStoredAsText="1"/>',
    );
  });
});

describe("(l) a stream with blocks, groupBy and a tables binding", () => {
  async function setup() {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const sheet = workbook.sheet("Orders");
    const ordersTable = await sheet.table("orders", { schema: orders, groupBy: [...groupBy] });
    return { workbook, sheet, ordersTable };
  }

  it("rejects a block declared after rows were committed", async () => {
    const { workbook, sheet, ordersTable } = await setup();
    await ordersTable.commit({ rows: orderRows.slice(0, 1) });
    expect(() =>
      sheet.block("head", {
        place: { above: "orders" },
        kpis: [{ label: "Qty", value: ordersTable.column("qty").sum() }],
      }),
    ).toThrow('Block "head": declare it before committing rows to "orders"');
    await workbook.dispose();
  });

  it("rejects a reader declared after the table it reads has rows", async () => {
    const { workbook, ordersTable } = await setup();
    await ordersTable.commit({ rows: orderRows.slice(0, 1) });
    await expect(
      workbook.sheet("Summary").table("kpis", { schema: kpis, tables: { orders: ordersTable } }),
    ).rejects.toThrow(/'orders'/);
    await workbook.dispose();
  });

  it("rejects rows committed to the grouped table after its reader started", async () => {
    const { workbook, ordersTable } = await setup();
    const kpiTable = await workbook
      .sheet("Summary")
      .table("kpis", { schema: kpis, tables: { orders: ordersTable } });
    await ordersTable.commit({ rows: orderRows.slice(0, 2) });
    await kpiTable.commit({ rows: [{ label: "All" }] });
    await expect(ordersTable.commit({ rows: orderRows.slice(2) })).rejects.toThrow(/'kpis'/);
    await workbook.dispose();
  });

  it("rejects unsorted rows in the grouped table", async () => {
    const { workbook, ordersTable } = await setup();
    await ordersTable.commit({ rows: [orderRows[0]!, orderRows[2]!] });
    await expect(ordersTable.commit({ rows: [orderRows[1]!] })).rejects.toThrow(/North/);
    await workbook.dispose();
  });
});
