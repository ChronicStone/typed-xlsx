import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vite-plus/test";
import {
  createExcelSchema,
  createWorkbook,
  defineSpreadsheetTheme,
  spreadsheetThemes,
  type ExcelTableSchemaDefinition,
  type TableSelection,
} from "../src";
import { unzipWorkbookEntries, workbookArchiveText } from "./support/xlsx";

describe("public buffered api", () => {
  it("infers selection ids from the schema and preserves transform value types", () => {
    type Order = {
      amount: number;
      name: string;
      lines: Array<{ sku: string; qty: number }>;
    };

    const schema = createExcelSchema<Order>({ mode: "report" })
      .column("name", {
        accessor: "name",
      })
      .column("amount", {
        accessor: "amount",
      })
      .column("lineCount", {
        accessor: "lines",
        transform: ({ value }) => {
          expectTypeOf(value).toEqualTypeOf<Order["lines"]>();
          return value.length;
        },
        summary: (summary) => [
          summary.cell({
            init: () => 0,
            step: (acc, row) => {
              expectTypeOf(acc).toEqualTypeOf<number>();
              expectTypeOf(row).toEqualTypeOf<Order>();
              return acc + row.lines.length;
            },
            finalize: (acc) => acc,
          }),
        ],
      })
      .build();

    type Selection = TableSelection<"name" | "amount" | "lineCount">;

    expectTypeOf<Selection["include"]>().toEqualTypeOf<
      readonly ("name" | "amount" | "lineCount")[] | undefined
    >();

    createWorkbook()
      .sheet("Orders")
      .table("orders", {
        rows: [],
        schema,
        select: {
          include: ["name", "lineCount"],
          exclude: ["amount"],
        },
      });

    createWorkbook()
      .sheet("Orders")
      .table("orders-invalid", {
        rows: [],
        schema,
        select: {
          // @ts-expect-error invalid column id should be rejected
          include: ["email"],
        },
      });
  });

  it("supports typed selection for group ids and requires group context", () => {
    type Row = { name: string; orgs: number[] };

    const schema = createExcelSchema<Row, { memberships: number[] }>({ mode: "report" })
      .column("name", { accessor: "name" })
      .dynamic("memberships", (builder, { ctx }) => {
        for (const id of ctx.memberships) {
          builder.column(`org-${id}`, {
            accessor: (row) => row.orgs.includes(id),
          });
        }
      })
      .build();

    createWorkbook()
      .sheet("Sheet")
      .table("groups", {
        rows: [],
        schema,
        context: { memberships: [] },
        select: { exclude: ["memberships"] },
      });

    expect(() => {
      const workbook = createWorkbook();
      workbook.sheet("Sheet").table("groups-runtime", {
        rows: [{ name: "Ada", orgs: [1, 2] }],
        schema,
        context: { memberships: [1, 2] },
        select: { exclude: ["memberships"] },
      });
      workbook.toUint8ArraySync();
    }).not.toThrow();

    createWorkbook()
      .sheet("Sheet")
      .table("groups-invalid", {
        rows: [],
        schema,
        context: { memberships: [1, 2, 3] },
        select: {
          // @ts-expect-error generated child ids are not part of the public select API
          exclude: ["org-2"],
        },
      });

    createWorkbook()
      .sheet("Sheet")
      // @ts-expect-error contextful schemas always require context
      .table("groups-missing-context", { rows: [], schema, select: { include: ["memberships"] } });
  });

  it("supports flat column groups in buffered native Excel table schemas", () => {
    type Row = { memberships: number[]; name: string };

    const schema = createExcelSchema<Row, { memberships: number[] }>({ mode: "excel-table" })
      .column("name", { accessor: "name" })
      .dynamic("memberships", (builder, { ctx }) => {
        for (const id of ctx.memberships) {
          builder.column(`org-${id}`, {
            accessor: (row) => row.memberships.includes(id),
          });
        }
      })
      .build();

    expect(() => {
      const workbook = createWorkbook();
      workbook.sheet("Sheet").table("groups", {
        rows: [{ memberships: [1], name: "Ada" }],
        schema,
        context: { memberships: [1, 2] },
      });
      workbook.toUint8ArraySync();
    }).not.toThrow();
  });

  it("allows formulas inside groups to reference outer predecessor columns in buffered mode", () => {
    const schema = createExcelSchema<{ amount: number }>({ mode: "report" })
      .column("amount", { accessor: "amount" })
      .group("derived", (builder) => {
        builder
          .column("doubleAmount", {
            formula: ({ refs }) => refs.column("amount").mul(2),
          })
          .column("tripleAmount", {
            formula: ({ refs }) => refs.column("doubleAmount").add(refs.column("amount")),
          });
      })
      .build();

    const workbook = createWorkbook();
    workbook.sheet("Orders").table("orders", {
      rows: [{ amount: 3 }],
      schema,
    });

    const content = workbookArchiveText(workbook.toUint8ArraySync());
    expect(content).toContain("<f>(A3*2)</f>");
    expect(content).toContain("<f>(B3+A3)</f>");
  });

  it("allows formulas inside groups to reference outer predecessor columns in buffered excel-table mode", () => {
    const schema = createExcelSchema<{ amount: number }>({ mode: "excel-table" })
      .column("amount", { accessor: "amount" })
      .group("derived", (builder) => {
        builder
          .column("doubleAmount", {
            formula: ({ refs }) => refs.column("amount").mul(2),
          })
          .column("tripleAmount", {
            formula: ({ refs }) => refs.column("doubleAmount").add(refs.column("amount")),
          });
      })
      .build();

    const workbook = createWorkbook();
    workbook.sheet("Orders").table("orders", {
      rows: [{ amount: 3 }],
      schema,
    });

    const content = workbookArchiveText(workbook.toUint8ArraySync());
    expect(content).toContain("<f>(orders[[#This Row],[Amount]]*2)</f><v>6</v>");
    expect(content).toContain(
      "<f>(orders[[#This Row],[Double amount]]+orders[[#This Row],[Amount]])</f><v>9</v>",
    );
  });

  it("supports aggregating dynamic groups from later buffered report formulas", () => {
    const schema = createExcelSchema<{ amount: number }>({ mode: "report" })
      .column("amount", { accessor: "amount" })
      .group("derived", (builder) => {
        builder
          .column("doubleAmount", {
            formula: ({ refs }) => refs.column("amount").mul(2),
          })
          .column("tripleAmount", {
            formula: ({ refs }) => refs.column("amount").mul(3),
          });
      })
      .column("derivedTotal", {
        formula: ({ refs, fx }) => fx.sum(refs.group("derived")),
      })
      .column("derivedMax", {
        formula: ({ refs, fx }) => fx.max(refs.group("derived")),
      })
      .column("derivedCount", {
        formula: ({ refs, fx }) => fx.count(refs.group("derived")),
      })
      .build();

    const workbook = createWorkbook();
    workbook.sheet("Orders").table("orders", {
      rows: [{ amount: 3 }],
      schema,
    });

    const content = workbookArchiveText(workbook.toUint8ArraySync());
    expect(content).toContain("<f>SUM(B3,C3)</f>");
    expect(content).toContain("<f>MAX(B3,C3)</f>");
    expect(content).toContain("<f>COUNT(B3,C3)</f>");
  });

  it("supports opting out of grouped report headers for flat header rendering", () => {
    const schema = createExcelSchema<{ amount: number }>({ mode: "report" })
      .column("amount", { accessor: "amount" })
      .group("derived", (builder) => {
        builder.column("doubleAmount", {
          formula: ({ refs }) => refs.column("amount").mul(2),
        });
      })
      .build();

    const workbook = createWorkbook();
    workbook.sheet("Orders").table("orders", {
      rows: [{ amount: 3 }],
      schema,
      render: { groupHeaders: false },
    });

    const content = workbookArchiveText(workbook.toUint8ArraySync());
    expect(content).toContain("<f>(A2*2)</f>");
    expect(content).not.toContain("Derived");
  });

  it("supports aggregating dynamic groups from later buffered excel-table formulas", () => {
    const schema = createExcelSchema<{ amount: number }>({ mode: "excel-table" })
      .column("amount", { accessor: "amount" })
      .group("derived", (builder) => {
        builder
          .column("doubleAmount", {
            formula: ({ refs }) => refs.column("amount").mul(2),
          })
          .column("tripleAmount", {
            formula: ({ refs }) => refs.column("amount").mul(3),
          });
      })
      .column("derivedTotal", {
        formula: ({ refs, fx }) => fx.sum(refs.group("derived")),
      })
      .column("derivedAverage", {
        formula: ({ refs, fx }) => fx.average(refs.group("derived")),
      })
      .build();

    const workbook = createWorkbook();
    workbook.sheet("Orders").table("orders", {
      rows: [{ amount: 3 }],
      schema,
    });

    const content = workbookArchiveText(workbook.toUint8ArraySync());
    expect(content).toContain(
      "<f>SUM(orders[[#This Row],[Double amount]],orders[[#This Row],[Triple amount]])</f><v>15</v>",
    );
    expect(content).toContain(
      "<f>AVERAGE(orders[[#This Row],[Double amount]],orders[[#This Row],[Triple amount]])</f><v>7.5</v>",
    );
  });

  it("does not require context for groups without a context parameter", () => {
    const schema = createExcelSchema<{ name: string; tags: string[] }>({ mode: "report" })
      .column("name", { accessor: "name" })
      .group("derived", (builder) => {
        builder.column("tagCount", { accessor: (row) => row.tags.length });
      })
      .build();

    const workbook = createWorkbook();
    workbook.sheet("Sheet").table("derived", {
      rows: [{ name: "Ada", tags: ["a", "b"] }],
      schema,
      select: { include: ["derived", "name"] },
    });

    const content = workbookArchiveText(workbook.toUint8ArraySync());
    expect(content).toContain("Name");
    expect(content).toContain("Derived");
    expect(content).toContain("Tag count");
    expect(content).toMatch(/<c [^>]*><v>2<\/v><\/c>/);
  });

  it("keeps explicitly included grouped child columns in buffered selections", () => {
    const schema = createExcelSchema<{
      accountName: string;
      arr: number;
      projectedArr: number;
      nrr: number;
      healthScore: number;
      executiveSummary: string;
    }>({ mode: "report" })
      .column("accountName", { accessor: "accountName" })
      .group("commercial", (builder) =>
        builder
          .column("arr", { accessor: "arr" })
          .column("projectedArr", { accessor: "projectedArr" })
          .column("nrr", { accessor: "nrr" }),
      )
      .group("adoption", (builder) => builder.column("healthScore", { accessor: "healthScore" }))
      .group("renewal", (builder) =>
        builder.column("executiveSummary", { accessor: "executiveSummary" }),
      )
      .build();

    const workbook = createWorkbook();
    workbook.sheet("Board").table("watchlist", {
      rows: [
        {
          accountName: "Acme",
          arr: 10,
          projectedArr: 12,
          nrr: 1.1,
          healthScore: 88,
          executiveSummary: "Healthy",
        },
      ],
      schema,
      select: {
        include: ["accountName", "arr", "projectedArr", "nrr", "healthScore", "executiveSummary"],
      },
    });

    const content = workbookArchiveText(workbook.toUint8ArraySync());
    expect(content).toContain("Account name");
    expect(content).toContain("Arr");
    expect(content).toContain("Projected arr");
    expect(content).toContain("Nrr");
    expect(content).toContain("Health score");
    expect(content).toContain("Executive summary");
  });

  it("supports theme slot resolution and extension", () => {
    const theme = defineSpreadsheetTheme({
      slots: {
        header: {
          fill: { color: { rgb: "112233" } },
        },
      },
    });

    const extended = theme.extend({
      slots: {
        header: {
          font: { color: { rgb: "FFFFFF" } },
        },
      },
    });

    expect(theme.slot("header").fill?.color).toEqual({ rgb: "112233" });
    expect(extended.slot("header").fill?.color).toEqual({ rgb: "112233" });
    expect(extended.slot("header").font?.color).toEqual({ rgb: "FFFFFF" });
    expect(
      extended.slot("header", { alignment: { horizontal: "left" } }).alignment?.horizontal,
    ).toBe("left");
    expect(spreadsheetThemes.classic.slot("groupHeader").fill?.color).toBeDefined();
  });

  it("applies schema theme, then table theme, then explicit defaults", () => {
    const schemaTheme = defineSpreadsheetTheme({
      slots: {
        header: {
          fill: { color: { rgb: "111111" } },
          font: { color: { rgb: "EEEEEE" } },
        },
      },
    });
    const tableTheme = defineSpreadsheetTheme({
      slots: {
        header: {
          fill: { color: { rgb: "222222" } },
        },
      },
    });

    const schema = createExcelSchema<{ name: string }>({ mode: "report" })
      .theme(schemaTheme)
      .column("name", { accessor: "name" })
      .build();

    const workbook = createWorkbook();
    workbook.sheet("Orders").table("orders", {
      rows: [{ name: "Ada" }],
      schema,
      theme: tableTheme,
      defaults: {
        header: {
          style: {
            fill: { color: { rgb: "333333" } },
          },
        },
      },
    });

    const content = workbookArchiveText(workbook.toUint8ArraySync());
    expect(content).toContain("FF333333");
    expect(content).not.toContain("FF111111");
  });

  it("builds a workbook as a Uint8Array", () => {
    const schema = createExcelSchema<{ amount: number; name: string }>({ mode: "report" })
      .column("name", {
        accessor: "name",
      })
      .column("amount", {
        accessor: "amount",
      })
      .build();

    const workbook = createWorkbook();
    workbook.sheet("Orders").table("orders", {
      rows: [
        { amount: 3, name: "A" },
        { amount: 7, name: "B" },
      ],
      schema,
    });

    const bytes = workbook.toUint8ArraySync();
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
  });

  it("can write a buffered workbook directly to a file path", async () => {
    const schema = createExcelSchema<{ value: string }>({ mode: "excel-table" })
      .column("value", {
        accessor: "value",
      })
      .build();

    const workbook = createWorkbook();
    workbook.sheet("Logs").table("logs", {
      rows: [{ value: "line-1" }, { value: "line-2" }],
      schema,
    });

    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "typed-xlsx-public-buffered-"));
    const filePath = path.join(directory, "report.xlsx");

    await workbook.writeToFile(filePath);

    const bytes = fs.readFileSync(filePath);
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
  });

  it("expands grouped columns from table context in buffered mode", () => {
    type User = {
      firstName: string;
      organizations: Array<{ id: number; name: string }>;
    };

    const schema = createExcelSchema<User, { orgs: Array<{ id: number; name: string }> }>({
      mode: "report",
    })
      .column("firstName", {
        accessor: "firstName",
      })
      .dynamic("orgs", (builder, { ctx }) => {
        for (const org of ctx.orgs) {
          builder.column(`org-${org.id}`, {
            header: org.name,
            accessor: (row) => row.organizations.some((entry) => entry.id === org.id),
          });
        }
      })
      .build();

    const workbook = createWorkbook();
    workbook.sheet("Users").table("users", {
      rows: [
        {
          firstName: "Ada",
          organizations: [
            { id: 1, name: "Core" },
            { id: 3, name: "Labs" },
          ],
        },
      ],
      schema,
      context: {
        orgs: [
          { id: 1, name: "Core" },
          { id: 2, name: "Finance" },
          { id: 3, name: "Labs" },
        ],
      },
    });

    const content = workbookArchiveText(workbook.toUint8ArraySync());
    expect(content).toContain("Core");
    expect(content).toContain("Finance");
    expect(content).toContain("Labs");
  });

  it("accepts buffered autoFilter table options through the public api", () => {
    const schema = createExcelSchema<{ value: string }>({ mode: "report" })
      .column("value", {
        accessor: "value",
      })
      .build();

    const workbook = createWorkbook();
    workbook.sheet("Logs").table("logs", {
      autoFilter: true,
      rows: [{ value: "line-1" }],
      schema,
    });

    const content = workbookArchiveText(workbook.toUint8ArraySync());
    expect(content).toContain('<autoFilter ref="A1:A2"/>');
  });

  it("accepts buffered native Excel table options through the public api", () => {
    const schema = createExcelSchema<{ value: string }>({ mode: "excel-table" })
      .column("value", {
        accessor: "value",
      })
      .build();

    expect(() => {
      const workbook = createWorkbook();
      workbook.sheet("Logs").table("logs", {
        autoFilter: true,
        name: "LogsTable",
        rows: [{ value: "line-1" }],
        schema,
      });
      workbook.toUint8ArraySync();
    }).not.toThrow();

    expect(() => {
      const workbook = createWorkbook();
      workbook.sheet("Logs").table("logs", {
        autoFilter: true,
        rows: [{ value: "line-1" }],
        schema,
      });
      workbook.toUint8ArraySync();
    }).not.toThrow();
  });

  it("accepts buffered native Excel totals-row options through the public api", () => {
    const schema = createExcelSchema<{ amount: number; label: string }>({ mode: "excel-table" })
      .column("label", {
        accessor: "label",
        totalsRow: { label: "TOTAL" },
      })
      .column("amount", {
        accessor: "amount",
        totalsRow: { function: "sum" },
      })
      .build();

    expect(() => {
      const workbook = createWorkbook();
      workbook.sheet("Orders").table("orders", {
        rows: [
          { amount: 3, label: "A" },
          { amount: 7, label: "B" },
        ],
        schema,
        totalsRow: true,
      });
      workbook.toUint8ArraySync();
    }).not.toThrow();
  });

  it("accepts excel-table formula columns through the public buffered api", () => {
    const schema = createExcelSchema<{ qty: number; unitPrice: number }>({ mode: "excel-table" })
      .column("qty", {
        accessor: "qty",
      })
      .column("unitPrice", {
        accessor: "unitPrice",
      })
      .column("lineTotal", {
        formula: ({ refs }) => refs.column("qty").mul(refs.column("unitPrice")),
      })
      .build();

    const workbook = createWorkbook();
    workbook.sheet("Orders").table("orders", {
      rows: [{ qty: 3, unitPrice: 7 }],
      schema,
    });

    const content = workbookArchiveText(workbook.toUint8ArraySync());
    expect(content).toContain(
      "<f>(orders[[#This Row],[Qty]]*orders[[#This Row],[Unit price]])</f><v>21</v>",
    );
  });

  it("rejects buffered native Excel tables that would produce merged body rows", () => {
    const schema = {
      kind: "excel-table",
      columns: [
        { accessor: "id", id: "id" },
        {
          accessor: (row: { id: string; tags: string[] }) => row.tags.join(", "),
          id: "tagList",
          transform: (_value: string, row: { id: string; tags: string[] }) => row.tags,
        },
      ],
    } as unknown as ExcelTableSchemaDefinition<{ id: string; tags: string[] }, "id" | "tagList">;

    expect(() => {
      const workbook = createWorkbook();
      workbook.sheet("Logs").table("logs", {
        rows: [{ id: "1", tags: ["a", "b"] }],
        schema,
      });
      workbook.toUint8ArraySync();
    }).toThrow(
      "Native Excel tables require flat physical rows. Remove array-expanded columns and merged body cells, or use the default report table mode.",
    );
  });

  it("supports formula summaries through the public buffered api", () => {
    const schema = createExcelSchema<{ amount: number; label: string }>({ mode: "report" })
      .column("label", {
        accessor: "label",
        summary: (summary) => [summary.label("TOTAL")],
      })
      .column("amount", {
        accessor: "amount",
        summary: (summary) => [summary.formula("sum")],
      })
      .build();

    const workbook = createWorkbook();
    workbook.sheet("Orders").table("orders", {
      rows: [
        { amount: 3, label: "A" },
        { amount: 7, label: "B" },
      ],
      schema,
    });

    const content = workbookArchiveText(workbook.toUint8ArraySync());
    expect(content).toContain("<f>SUM(B2:B3)</f>");
  });

  it("supports richer summary formula callbacks through the public buffered api", () => {
    const schema = createExcelSchema<{ amount: number; label: string }>({ mode: "report" })
      .column("label", {
        accessor: "label",
        summary: (summary) => [summary.label("TOTAL")],
      })
      .column("amount", {
        accessor: "amount",
        summary: (summary) => [
          summary.formula(({ column, fx }) => fx.round(column.cells().sum(), 2)),
        ],
      })
      .build();

    const workbook = createWorkbook();
    workbook.sheet("Orders").table("orders", {
      rows: [
        { amount: 3.125, label: "A" },
        { amount: 7.333, label: "B" },
      ],
      schema,
    });

    const content = workbookArchiveText(workbook.toUint8ArraySync());
    expect(content).toContain("<f>ROUND(SUM(B2:B3),2)</f>");
  });

  it("supports formula columns through the public buffered api", () => {
    const schema = createExcelSchema<{ qty: number; unitPrice: number }>({ mode: "report" })
      .column("qty", {
        accessor: "qty",
      })
      .column("unitPrice", {
        accessor: "unitPrice",
      })
      .column("lineTotal", {
        formula: ({ refs }) => refs.column("qty").mul(refs.column("unitPrice")),
      })
      .build();

    const workbook = createWorkbook();
    workbook.sheet("Orders").table("orders", {
      rows: [{ qty: 3, unitPrice: 7 }],
      schema,
    });

    const content = workbookArchiveText(workbook.toUint8ArraySync());
    expect(content).toContain("<f>(A2*B2)</f>");
  });

  it("supports the public validation builder api with integer and lazy messages", () => {
    type Row = {
      amount: number;
      status: "draft" | "active" | "archived";
    };

    const schema = createExcelSchema<Row>({ mode: "report" })
      .column("status", {
        header: () => "Status",
        accessor: "status",
        validation: (v) =>
          v
            .list(["draft", "active", "archived"])
            .prompt({ title: () => "Allowed values", message: () => "Choose a status" })
            .error({ title: () => "Invalid status", message: () => "Use a known status" }),
      })
      .column("amount", {
        header: () => "Amount",
        accessor: "amount",
        validation: (v) => v.integer().between(1, 10),
      })
      .build();

    const workbook = createWorkbook();
    workbook.sheet("Orders").table("orders", {
      rows: [{ amount: 3, status: "draft" }],
      schema,
    });

    const content = workbookArchiveText(workbook.toUint8ArraySync());
    expect(content).toContain("<dataValidations");
    expect(content).toContain('type="whole"');
    expect(content).toContain('promptTitle="Allowed values"');
    expect(content).toContain('errorTitle="Invalid status"');
  });

  it("supports sheet protection and unlocked cell styles through the public buffered api", () => {
    const schema = createExcelSchema<{ input: number; formulaValue: number }>({ mode: "report" })
      .column("input", {
        accessor: "input",
        style: {
          protection: { locked: false },
        },
      })
      .column("formulaValue", {
        formula: ({ refs }) => refs.column("input").mul(2),
        style: {
          protection: { hidden: true },
        },
      })
      .build();

    const workbook = createWorkbook();
    workbook
      .sheet("Protected", {
        protection: {
          selectUnlockedCells: true,
          selectLockedCells: false,
        },
      })
      .table("protected", {
        rows: [{ input: 5, formulaValue: 10 }],
        schema,
      });

    const content = workbookArchiveText(workbook.toUint8ArraySync());
    expect(content).toContain("<sheetProtection");
    expect(content).toContain('applyProtection="1"');
    expect(content).toContain('<protection locked="0"/>');
    expect(content).toContain('<protection hidden="1"/>');
  });

  it("writes 0 for each action a protected sheet allows, since Excel locks it when absent", async () => {
    const schema = createExcelSchema<{ amount: number }>()
      .column("amount", { accessor: "amount" })
      .build();

    const workbook = createWorkbook();
    workbook
      .sheet("Protected", {
        protection: {
          sort: true,
          autoFilter: true,
          formatCells: true,
          insertRows: true,
          deleteRows: false,
          objects: false,
          selectLockedCells: false,
        },
      })
      .table("protected", { rows: [{ amount: 1 }], schema });

    const content = workbookArchiveText(await workbook.toUint8Array());
    const tag = content.match(/<sheetProtection[^>]*\/>/)?.[0] ?? "";
    for (const allowed of ["sort", "autoFilter", "formatCells", "insertRows"]) {
      expect(tag).toContain(` ${allowed}="0"`);
    }
    for (const locked of ["sheet", "objects", "selectLockedCells"]) {
      expect(tag).toContain(` ${locked}="1"`);
    }
    // Not allowed and left to Excel's default, which locks it.
    expect(tag).not.toContain("deleteRows=");
  });

  it("supports sheet passwords and workbook structure protection through the public buffered api", () => {
    const schema = createExcelSchema<{ input: number }>({ mode: "report" })
      .column("input", {
        accessor: "input",
        style: {
          protection: { locked: false },
        },
      })
      .build();

    const workbook = createWorkbook({
      protection: {
        password: "open-sesame",
        structure: true,
      },
    });
    workbook
      .sheet("Protected", {
        protection: {
          password: "sheet-secret",
          selectUnlockedCells: true,
        },
      })
      .table("protected", {
        rows: [{ input: 5 }],
        schema,
      });

    const content = workbookArchiveText(workbook.toUint8ArraySync());
    expect(content).toContain("<workbookProtection");
    expect(content).toContain('lockStructure="1"');
    expect(content).toContain('workbookPassword="');
    expect(content).toContain("<sheetProtection");
    expect(content).toContain('password="');
  });

  it("supports independent hyperlinks through the public buffered api", () => {
    const schema = createExcelSchema<{
      customer: string;
      id: string;
      linked: boolean;
    }>({ mode: "report" })
      .column("customer", {
        accessor: "customer",
        hyperlink: (row) =>
          row.linked
            ? { target: `https://example.com/customers/${row.id}`, tooltip: "Open customer" }
            : null,
      })
      .build();

    const workbook = createWorkbook();
    workbook.sheet("Orders").table("orders", {
      rows: [
        { customer: "Acme", id: "c_1", linked: true },
        { customer: "No Link", id: "c_2", linked: false },
      ],
      schema,
    });

    const content = workbookArchiveText(workbook.toUint8ArraySync());
    expect(content).toContain("<hyperlinks>");
    expect(content).toContain('Target="https://example.com/customers/c_1"');
    expect(content).not.toContain('Target="https://example.com/customers/c_2"');
  });
});

describe("toBlob", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  type Row = { id: number; name: string };
  const schema = createExcelSchema<Row>({ mode: "report" })
    .column("id", { accessor: "id" })
    .column("name", { accessor: "name" })
    .build();
  const rows = Array.from({ length: 2_000 }, (_, index) => ({
    id: index,
    name: `Customer ${index}`,
  }));

  function buildWorkbook() {
    const workbook = createWorkbook();
    workbook.sheet("Orders").table("orders", { rows, schema });
    return workbook;
  }

  it("resolves with an xlsx Blob that holds the same parts as toUint8Array()", async () => {
    const workbook = buildWorkbook();
    const blob = await workbook.toBlob();

    expect(blob.type).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    expect(unzipWorkbookEntries(new Uint8Array(await blob.arrayBuffer()))).toEqual(
      unzipWorkbookEntries(workbook.toUint8ArraySync()),
    );
  });

  it("is available from a sheet too", async () => {
    const blob = await createWorkbook().sheet("Orders").table("orders", { rows, schema }).toBlob();

    expect(blob.size).toBeGreaterThan(0);
  });

  it("compresses without node:zlib, in toUint8Array() and toBlob() alike", async () => {
    const withZlib = buildWorkbook().toUint8ArraySync();
    vi.stubGlobal("process", { ...process, getBuiltinModule: undefined });

    const workbook = buildWorkbook();
    const bytes = await workbook.toUint8Array();
    const blob = new Uint8Array(await (await workbook.toBlob()).arrayBuffer());

    for (const compressed of [bytes, blob]) {
      expect(compressed.length).toBeLessThan(withZlib.length * 1.1);
      expect(unzipWorkbookEntries(compressed)).toEqual(unzipWorkbookEntries(withZlib));
    }
  });

  it("makes toUint8ArraySync() throw without node:zlib instead of storing entries", () => {
    vi.stubGlobal("process", { ...process, getBuiltinModule: undefined });
    expect(() => buildWorkbook().toUint8ArraySync()).toThrow("toUint8ArraySync() needs node:zlib");
  });

  it("resolves the same file from toUint8Array() and toUint8ArraySync() with node:zlib", async () => {
    expect(unzipWorkbookEntries(await buildWorkbook().toUint8Array())).toEqual(
      unzipWorkbookEntries(buildWorkbook().toUint8ArraySync()),
    );
  });

  it("explains toBuffer() when Buffer does not exist", () => {
    const workbook = buildWorkbook();
    vi.stubGlobal("Buffer", undefined);

    expect(() => workbook.toBuffer()).toThrow("toBuffer() needs Node's Buffer");
  });
});
