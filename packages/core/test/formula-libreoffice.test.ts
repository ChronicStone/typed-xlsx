import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook } from "../src";
import type { FormulaFunctions, FormulaOperand, FormulaValue } from "../src/formula/expr";
import { readWorkbookEntry, unzipWorkbookEntries } from "./support/xlsx";

/**
 * Recalculates the `fx` helpers in LibreOffice and checks the results, and checks that every value
 * typed-xlsx caches in an excel table is the one LibreOffice computes. Skipped without `soffice`.
 */

const SOFFICE = [
  process.env.SOFFICE_PATH,
  "/opt/homebrew/bin/soffice",
  "/usr/local/bin/soffice",
  "/usr/bin/soffice",
  "/Applications/LibreOffice.app/Contents/MacOS/soffice",
].find((path): path is string => !!path && existsSync(path));

type Row = { qty: number; price: number; name: string; due: Date; empty: string | null };
type Refs = {
  column(id: "qty" | "price" | "name" | "due" | "empty"): FormulaOperand<string, never>;
};
type Case = {
  id: string;
  build: (fx: FormulaFunctions<string, never>, refs: Refs) => FormulaValue<string, never>;
  expected: string;
};

const row: Row = {
  qty: 7,
  price: 2.345,
  name: "  Ada  Lovelace ",
  due: new Date(Date.UTC(2024, 0, 31)),
  empty: null,
};

const cases: Case[] = [
  { id: "ifError", build: (fx, r) => fx.ifError(r.column("qty").div(0), -1), expected: "-1" },
  { id: "ifErrorOk", build: (fx, r) => fx.ifError(r.column("qty").div(2), -1), expected: "3.5" },
  { id: "ifNa", build: (fx, r) => fx.ifNa(r.column("qty"), 0), expected: "7" },
  {
    id: "isBlank",
    build: (fx, r) => fx.if(fx.isBlank(r.column("empty")), "y", "n"),
    expected: "y",
  },
  {
    id: "isBlankText",
    build: (fx, r) => fx.if(fx.isBlank(r.column("name")), "y", "n"),
    expected: "n",
  },
  { id: "roundUp", build: (fx, r) => fx.roundUp(r.column("price"), 2), expected: "2.35" },
  { id: "roundDown", build: (fx, r) => fx.roundDown(r.column("price"), 1), expected: "2.3" },
  { id: "roundUpNeg", build: (fx) => fx.roundUp(-2.1), expected: "-3" },
  { id: "int", build: (fx) => fx.int(-1.5), expected: "-2" },
  { id: "mod", build: (fx, r) => fx.mod(r.column("qty").mul(-1), 3), expected: "2" },
  { id: "power", build: (fx, r) => fx.power(r.column("qty"), 2), expected: "49" },
  { id: "sqrt", build: (fx) => fx.sqrt(16), expected: "4" },
  // No boolean here: LibreOffice joins TRUE as "1" where Excel writes "TRUE".
  { id: "concat", build: (fx, r) => fx.concat("x", r.column("qty"), "y"), expected: "x7y" },
  { id: "text", build: (fx, r) => fx.text(r.column("price"), "0.0"), expected: "2.3" },
  { id: "left", build: (fx, r) => fx.left(fx.trim(r.column("name")), 3), expected: "Ada" },
  { id: "right", build: (fx, r) => fx.right(r.column("name"), 3), expected: "ce " },
  { id: "len", build: (fx, r) => fx.len(r.column("name")), expected: "16" },
  { id: "upper", build: (fx, r) => fx.upper(fx.trim(r.column("name"))), expected: "ADA LOVELACE" },
  { id: "lower", build: (fx) => fx.lower("AbC"), expected: "abc" },
  { id: "trim", build: (fx, r) => fx.trim(r.column("name")), expected: "Ada Lovelace" },
  { id: "date", build: (fx) => fx.date(2024, 14, 1), expected: "45689" },
  { id: "year", build: (fx, r) => fx.year(r.column("due")), expected: "2024" },
  { id: "month", build: (fx, r) => fx.month(r.column("due")), expected: "1" },
  { id: "day", build: (fx, r) => fx.day(r.column("due")), expected: "31" },
  { id: "eomonth", build: (fx, r) => fx.eoMonth(r.column("due"), 1), expected: "45351" },
  {
    id: "countA",
    build: (fx, r) => fx.countA(r.column("qty"), r.column("empty"), "a"),
    expected: "2",
  },
  { id: "call", build: (fx, r) => fx.call("SIGN", r.column("qty").mul(-1)), expected: "-1" },
  { id: "concatBig", build: (fx) => fx.concat("x", 999999999999999), expected: "x999999999999999" },
  // A formula that reads an empty cell is 0 for Excel, not an empty cell.
  { id: "copyEmpty", build: (_fx, r) => r.column("empty"), expected: "0" },
  {
    id: "blankOfCopy",
    build: (fx, r) => fx.if(fx.isBlank(r.column("copyEmpty" as "qty")), "y", "n"),
    expected: "n",
  },
  {
    id: "countAOfCopy",
    build: (fx, r) => fx.countA(r.column("copyEmpty" as "qty")),
    expected: "1",
  },
  {
    id: "concatOfCopy",
    build: (fx, r) => fx.concat(r.column("copyEmpty" as "qty"), "x"),
    expected: "0x",
  },
];

function buildSchema(mode: "report" | "excel-table") {
  let builder = createExcelSchema<Row>({ mode } as { mode: "report" })
    .column("qty", { header: "qty", accessor: "qty" })
    .column("price", { header: "price", accessor: "price" })
    .column("name", { header: "name", accessor: "name" })
    .column("due", { header: "due", accessor: "due" })
    .column("empty", { header: "empty", accessor: "empty" });

  for (const entry of cases) {
    builder = builder.column(
      entry.id as "qty",
      {
        header: entry.id,
        // Plain numbers in the CSV, not LibreOffice's date display for DATE results.
        format: "0.######",
        formula: ({ fx, refs }: { fx: unknown; refs: unknown }) =>
          entry.build(fx as FormulaFunctions<string, never>, refs as Refs),
      } as never,
    );
  }

  return builder.build();
}

/** Minimal CSV reader for LibreOffice's output (comma separated, double-quoted text). */
function parseCsvLine(line: string) {
  const fields: string[] = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]!;
    if (quoted) {
      if (char === '"' && line[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      fields.push(field);
      field = "";
    } else {
      field += char;
    }
  }
  fields.push(field);
  return fields;
}

function recalculate(bytes: Uint8Array) {
  const dir = mkdtempSync(join(tmpdir(), "typed-xlsx-lo-"));
  try {
    const file = join(dir, "formulas.xlsx");
    writeFileSync(file, bytes);
    execFileSync(
      SOFFICE!,
      [
        `-env:UserInstallation=${pathToFileURL(join(dir, "profile")).href}`,
        "--headless",
        "--convert-to",
        "csv",
        "--outdir",
        dir,
        file,
      ],
      { stdio: "ignore", timeout: 120_000 },
    );
    const lines = readFileSync(join(dir, "formulas.csv"), "utf8").split(/\r?\n/);
    const header = parseCsvLine(lines[0]!);
    // LibreOffice prints numbers in the system locale: read "3,5" as 3.5.
    const values = parseCsvLine(lines[1]!).map((value) =>
      /^-?\d+,\d+$/.test(value) ? value.replace(",", ".") : value,
    );
    return new Map(header.map((name, index) => [name, values[index] ?? ""]));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe.skipIf(!SOFFICE)("formula helpers recalculated by LibreOffice", () => {
  it("computes the expected value for every helper", { timeout: 180_000 }, () => {
    const workbook = createWorkbook();
    workbook.sheet("S").table("t", { schema: buildSchema("report"), rows: [row] });
    const computed = recalculate(workbook.toUint8Array());

    expect(Object.fromEntries(cases.map((entry) => [entry.id, computed.get(entry.id)]))).toEqual(
      Object.fromEntries(cases.map((entry) => [entry.id, entry.expected])),
    );

    // Every value cached in an excel table matches what LibreOffice computed.
    const table = createWorkbook();
    table.sheet("S").table("t", { schema: buildSchema("excel-table"), rows: [row] });
    const xml = readWorkbookEntry(
      unzipWorkbookEntries(table.toUint8Array()),
      "xl/worksheets/sheet1.xml",
    );
    const cached = [...xml.matchAll(/<c r="([A-Z]+)2"[^>]*><f>[^<]*<\/f>(?:<v>([^<]*)<\/v>)?/g)];
    expect(cached).toHaveLength(cases.length);
    const mismatches = cached.flatMap(([, , value], index) => {
      const entry = cases[index]!;
      if (value === undefined) return [];
      const libreOffice = computed.get(entry.id)!;
      const same =
        Number.isFinite(Number(value)) && libreOffice !== ""
          ? Math.abs(Number(value) - Number(libreOffice)) < 1e-9
          : value === libreOffice;
      return same ? [] : [`${entry.id}: cached ${value}, LibreOffice ${libreOffice}`];
    });
    expect(mismatches).toEqual([]);
    // Left to Excel: IFERROR over a real error, TEXT (locale-dependent), fx.call, and anything
    // reading a formula whose result is empty (Excel reads it as 0). The rest is
    // cached, so the comparison above covers it.
    expect(
      cached.flatMap(([, , value], index) => (value === undefined ? [cases[index]!.id] : [])),
    ).toEqual([
      "ifError",
      "text",
      "call",
      "copyEmpty",
      "blankOfCopy",
      "countAOfCopy",
      "concatOfCopy",
    ]);
  });
});
