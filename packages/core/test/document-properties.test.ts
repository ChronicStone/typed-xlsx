import { describe, expect, it } from "vite-plus/test";
import {
  createExcelSchema,
  createWorkbook,
  createWorkbookStream,
  type WorkbookOptions,
} from "../src";
import { MemoryWorkbookSink } from "./helpers";
import { unzipWorkbookEntries } from "./support/xlsx";

const schema = createExcelSchema<{ id: number }>().column("id", { accessor: "id" }).build();
const rows = [{ id: 1 }];

function buffered(options?: WorkbookOptions) {
  const workbook = createWorkbook(options);
  workbook.sheet("S").table("t", { schema, rows });
  return unzipWorkbookEntries(workbook.toUint8ArraySync());
}

async function streamed(options?: WorkbookOptions) {
  const workbook = createWorkbookStream({ tempStorage: "memory", ...options });
  const table = await workbook.sheet("S").table("t", { schema });
  await table.commit({ rows });
  const sink = new MemoryWorkbookSink();
  await workbook.pipeTo(
    new WritableStream({ write: (chunk) => sink.write(chunk), close: () => sink.close() }),
  );
  return unzipWorkbookEntries(sink.toUint8Array());
}

const properties = {
  title: "Q1 <sales> & returns",
  subject: "Sales",
  author: "Finance team",
  keywords: ["sales", "q1"],
  description: "Monthly export",
  category: "Reports",
  company: "Acme",
  created: new Date(Date.UTC(2026, 2, 14, 9, 30, 0, 250)),
  modified: new Date(Date.UTC(2026, 2, 15, 18, 0)),
} satisfies WorkbookOptions["properties"];

describe("document properties", () => {
  it("writes no docProps parts by default", async () => {
    for (const entries of [buffered(), await streamed()]) {
      expect([...entries.keys()].filter((name) => name.startsWith("docProps/"))).toEqual([]);
      expect(entries.get("_rels/.rels")).not.toContain("docProps");
    }
  });

  it("writes core.xml and app.xml in both writers", async () => {
    for (const entries of [buffered({ properties }), await streamed({ properties })]) {
      const core = entries.get("docProps/core.xml")!;
      expect(core).toContain("<dc:title>Q1 &lt;sales&gt; &amp; returns</dc:title>");
      expect(core).toContain("<dc:subject>Sales</dc:subject>");
      expect(core).toContain("<dc:creator>Finance team</dc:creator>");
      expect(core).toContain("<cp:keywords>sales; q1</cp:keywords>");
      expect(core).toContain("<dc:description>Monthly export</dc:description>");
      expect(core).toContain("<cp:category>Reports</cp:category>");
      expect(core).toContain(
        '<dcterms:created xsi:type="dcterms:W3CDTF">2026-03-14T09:30:00Z</dcterms:created>',
      );
      expect(core).toContain(
        '<dcterms:modified xsi:type="dcterms:W3CDTF">2026-03-15T18:00:00Z</dcterms:modified>',
      );
      expect(entries.get("docProps/app.xml")).toContain("<Company>Acme</Company>");

      const rels = entries.get("_rels/.rels")!;
      expect(rels).toContain(
        'Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"',
      );
      expect(rels).toContain(
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"',
      );
      const types = entries.get("[Content_Types].xml")!;
      expect(types).toContain(
        '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>',
      );
      expect(types).toContain(
        '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>',
      );
    }
  });

  it("writes only the core part when no company is given", () => {
    const entries = buffered({ properties: { title: "Only a title" } });
    expect(entries.get("docProps/core.xml")).toContain("<dc:title>Only a title</dc:title>");
    expect(entries.has("docProps/app.xml")).toBe(false);
    expect(entries.get("[Content_Types].xml")).not.toContain("app.xml");
  });

  it("rejects an invalid date", () => {
    expect(() => createWorkbook({ properties: { created: new Date(Number.NaN) } })).toThrow(
      "Workbook property created is an invalid Date.",
    );
  });
});
