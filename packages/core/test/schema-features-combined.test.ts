import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook } from "../src";
import * as Core from "../src/core";
import * as Internal from "../src/index-internal";
import { MemorySpoolFactory, MemoryWorkbookSink } from "./helpers";
import { libreOfficeCsvRows, SOFFICE } from "./support/libreoffice";
import { expectWorksheetChildOrder } from "./support/ooxml-order";
import {
  expectWorkbookXmlToBeWellFormed,
  readWorkbookEntry,
  unzipWorkbookEntries,
} from "./support/xlsx";

// Row styles, placement, icon sets and the numeric-text warning in one schema, with a group and a
// dynamic block, long French headers, both modes, both builders, and 0, 1 and many rows.

type Agence = {
  nom: string;
  codePostal: string;
  statut: "ouverte" | "fermée";
  ventes: Record<string, number>;
  objectif: number;
};

type Context = { mois: string[] };

const agences = (count: number): Agence[] =>
  Array.from({ length: count }, (_, index) => ({
    nom: `Agence ${index + 1}`,
    codePostal: String(75001 + index).padStart(5, "0"),
    statut: index % 3 === 2 ? "fermée" : "ouverte",
    ventes: { janvier: 10 + index, février: 20 + index },
    objectif: 25,
  }));

const build = (mode: "report" | "excel-table") =>
  createExcelSchema<Agence, Context>({ mode } as { mode: "report" })
    .column("nom", { header: "Nom de l'agence commerciale", accessor: "nom" })
    .column("codePostal", { header: "Code postal de l'établissement", accessor: "codePostal" })
    .column("statut", { header: "Statut d'ouverture au public", accessor: "statut" })
    .group("objectifs", { header: "Objectifs trimestriels de l'agence" }, (group) =>
      group.column("objectif", { header: "Objectif", accessor: "objectif" }),
    )
    .dynamic("mois", (builder, { ctx }) => {
      for (const mois of ctx.mois) {
        builder.column(mois, {
          header: `Ventes réalisées en ${mois}`,
          accessor: (row) => row.ventes[mois] ?? 0,
          iconSet: { icons: "3-arrows", steps: [15, 25] },
        });
      }
    })
    .column("total", {
      header: "Total des ventes",
      formula: ({ refs, fx }) => fx.sum(refs.dynamic("mois")),
      iconSet: { icons: "3-traffic-lights", steps: [30, 45] },
      place: { after: "nom" },
    })
    .rows({
      style: ({ rowIndex }) => (rowIndex % 2 === 1 ? { fill: { color: "F8FAFC" } } : undefined),
      conditionalStyle: (c) =>
        c.when(({ refs }) => refs.column("statut").eq("fermée"), {
          font: { italic: true, color: "64748B" },
        }),
    })
    .build();

const report = build("report");
// Typed as an Excel table schema: `build` returns the report type for both modes.
const table = build("excel-table") as unknown as ReturnType<typeof buildTable>;
function buildTable() {
  return createExcelSchema<Agence, Context>({ mode: "excel-table" }).build();
}
const context = { mois: ["janvier", "février"] };

function sheets(bytes: Uint8Array) {
  const entries = unzipWorkbookEntries(bytes);
  expectWorkbookXmlToBeWellFormed(entries);
  return [...entries]
    .filter(([path]) => /^xl\/worksheets\/sheet\d+\.xml$/.test(path))
    .map(([, xml]) => {
      expectWorksheetChildOrder(xml);
      return xml;
    });
}

describe("row styles, placement, icon sets and numeric text together", () => {
  for (const count of [0, 1, 50]) {
    it(`writes ${count} rows the same way from both builders, in both modes`, async () => {
      const rows = agences(count);
      const buffered = createWorkbook();
      buffered
        .sheet("Rapport", { protection: { password: "x" }, rightToLeft: true })
        .table("t", { schema: report, rows, context, title: "Ventes par agence" });
      buffered.sheet("Tableau").table("t", { schema: table, rows, context, name: "Ventes" });
      const bufferedSheets = sheets(await buffered.toUint8Array());

      const sink = new MemoryWorkbookSink();
      const stream = Internal.StreamWorkbookBuilder.create({
        sink,
        spoolFactory: new MemorySpoolFactory(),
      });
      const streamedReport = await stream
        .sheet("Rapport", { protection: { password: "x" }, rightToLeft: true })
        .table("t", { schema: report, context, title: "Ventes par agence" });
      for (let start = 0; start < rows.length; start += 20)
        await streamedReport.commit({ rows: rows.slice(start, start + 20) });
      const streamedTable = await stream
        .sheet("Tableau")
        .table("t", { schema: table, context, name: "Ventes" });
      await streamedTable.commit({ rows });
      await stream.finish();
      const streamedSheets = sheets(sink.toUint8Array());

      const features = (xml: string) => ({
        conditional: xml.match(/<conditionalFormatting.*?<\/conditionalFormatting>/g) ?? [],
        ignored: /<ignoredErrors>.*?<\/ignoredErrors>/.exec(xml)?.[0],
        header: /<row r="\d+"[^>]*>.*?<\/row>/.exec(xml)?.[0].length,
      });
      for (const [index, xml] of bufferedSheets.entries()) {
        expect(features(streamedSheets[index]!).conditional).toEqual(features(xml).conditional);
        expect(features(streamedSheets[index]!).ignored).toEqual(features(xml).ignored);
      }

      const [rapport, tableau] = bufferedSheets;
      if (count === 0) {
        expect(rapport).not.toContain("<conditionalFormatting");
        expect(rapport).not.toContain("<ignoredErrors");
        return;
      }
      // Report: title row 1, group band row 2, header row 3, body from row 4.
      // Columns: nom, total (placed), codePostal, statut, objectif, janvier, février.
      const last = 3 + count;
      expect(rapport).toContain(`<conditionalFormatting sqref="A4:G${last}">`);
      expect(rapport).toContain("($D4=&quot;fermée&quot;)");
      expect(rapport).toContain(
        `<conditionalFormatting sqref="B4:B${last}"><cfRule type="iconSet"`,
      );
      expect(rapport).toContain(`<ignoredError sqref="C4:C${last}" numberStoredAsText="1"/>`);
      expect(rapport).toMatch(/<c r="B4"[^>]*><f>SUM\(F4,G4\)<\/f>/);
      // Excel table: header row 1, body from row 2.
      expect(tableau).toContain(`<conditionalFormatting sqref="A2:G${count + 1}">`);
      expect(tableau).toContain(`<ignoredError sqref="C2:C${count + 1}" numberStoredAsText="1"/>`);
    });
  }

  it("writes the same file from typed-xlsx/core", async () => {
    const rows = agences(3);
    const full = createWorkbook();
    full.sheet("S").table("t", { schema: report, rows, context });
    const core = Core.createWorkbook();
    core.sheet("S").table("t", { schema: report, rows, context });
    const strip = (bytes: Uint8Array) =>
      readWorkbookEntry(unzipWorkbookEntries(bytes), "xl/worksheets/sheet1.xml");
    expect(strip(await core.toUint8Array())).toBe(strip(await full.toUint8Array()));
  });

  it.skipIf(!SOFFICE)(
    "computes the placed formula's values in LibreOffice",
    async () => {
      const workbook = createWorkbook();
      workbook.sheet("S").table("t", { schema: report, rows: agences(3), context });
      const csv = libreOfficeCsvRows(await workbook.toUint8Array());
      // Header rows, then: nom, total, codePostal, statut, objectif, janvier, février.
      const body = csv.slice(-3);
      expect(body.map((row) => row.slice(0, 3))).toEqual([
        ["Agence 1", "30", "75001"],
        ["Agence 2", "32", "75002"],
        ["Agence 3", "34", "75003"],
      ]);
    },
    120_000,
  );
});
