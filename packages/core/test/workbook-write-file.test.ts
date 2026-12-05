import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { createExcelSchema, createWorkbook } from "../src";
import { unzipWorkbookEntries } from "./support/xlsx";

const schema = createExcelSchema<{ id: number; at?: Date }>()
  .column("id", { accessor: "id" })
  .column("at", { accessor: "at" })
  .build();

const directories: string[] = [];

function makeTempDirectory() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "typed-xlsx-write-test-"));
  directories.push(directory);
  return directory;
}

afterEach(() => {
  vi.restoreAllMocks();
  for (const directory of directories.splice(0)) {
    fs.rmSync(directory, { force: true, recursive: true });
  }
});

function workbookWith(rows: Array<{ id: number; at?: Date }>) {
  const workbook = createWorkbook();
  workbook.sheet("S").table("t", { schema, rows });
  return workbook;
}

describe("createWorkbook().writeToFile()", () => {
  it("creates missing parent folders", async () => {
    const filePath = path.join(makeTempDirectory(), "reports", "2026", "march.xlsx");

    await workbookWith([{ id: 1 }]).writeToFile(filePath);

    const sheet = unzipWorkbookEntries(fs.readFileSync(filePath)).get("xl/worksheets/sheet1.xml");
    expect(sheet).toContain("<v>1</v>");
    expect(fs.readdirSync(path.dirname(filePath))).toEqual(["march.xlsx"]);
  });

  it("keeps the previous file and leaves no temp file when a write fails", async () => {
    const directory = makeTempDirectory();
    const filePath = path.join(directory, "report.xlsx");
    fs.writeFileSync(filePath, "previous");

    const handle = await fsp.open(path.join(directory, "probe"), "w");
    const prototype = Object.getPrototypeOf(handle);
    await handle.close();
    fs.rmSync(path.join(directory, "probe"));
    const failure = new Error("disk full");
    vi.spyOn(prototype, "write").mockImplementation(() => Promise.reject(failure));

    await expect(workbookWith([{ id: 1 }]).writeToFile(filePath)).rejects.toBe(failure);

    expect(fs.readFileSync(filePath, "utf8")).toBe("previous");
    expect(fs.readdirSync(directory)).toEqual(["report.xlsx"]);
  });

  it("does not touch the previous file when the workbook cannot be built", async () => {
    const directory = makeTempDirectory();
    const filePath = path.join(directory, "report.xlsx");
    fs.writeFileSync(filePath, "previous");

    await expect(
      workbookWith([{ id: 1, at: new Date(Number.NaN) }]).writeToFile(filePath),
    ).rejects.toThrow();

    expect(fs.readFileSync(filePath, "utf8")).toBe("previous");
    expect(fs.readdirSync(directory)).toEqual(["report.xlsx"]);
  });

  it("replaces an existing file", async () => {
    const directory = makeTempDirectory();
    const filePath = path.join(directory, "report.xlsx");
    fs.writeFileSync(filePath, "previous");

    await workbookWith([{ id: 7 }]).writeToFile(filePath);

    const sheet = unzipWorkbookEntries(fs.readFileSync(filePath)).get("xl/worksheets/sheet1.xml");
    expect(sheet).toContain("<v>7</v>");
    expect(fs.readdirSync(directory)).toEqual(["report.xlsx"]);
  });
});
