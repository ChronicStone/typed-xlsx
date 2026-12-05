import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { createExcelSchema, createWorkbookStream } from "../src";
import { unzipWorkbookEntries } from "./support/xlsx";

type Row = { n: number };

const schema = createExcelSchema<Row>()
  .column("n", {
    accessor: (row: Row) => {
      if (row.n === 7) throw new Error("bad row");
      return row.n;
    },
  })
  .build();

const directories: string[] = [];

function makeTempDirectory() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "typed-xlsx-dispose-test-"));
  directories.push(directory);
  return directory;
}

afterEach(() => {
  for (const directory of directories.splice(0)) {
    fs.rmSync(directory, { force: true, recursive: true });
  }
});

function spoolDirectories(directory: string) {
  return fs.readdirSync(directory).filter((name) => name.startsWith("typed-xlsx-"));
}

async function exportWithFailingCommit(tempDirectory: string) {
  await using workbook = createWorkbookStream({ tempDirectory });
  const table = await workbook.sheet("S").table("t", { schema });
  await table.commit({ rows: Array.from({ length: 5 }, (_, n) => ({ n })) });
  expect(spoolDirectories(tempDirectory)).toHaveLength(1);
  // The usual request handler: a later page fails and the error propagates.
  await table.commit({ rows: [{ n: 7 }] });
}

describe("await using createWorkbookStream()", () => {
  it("removes the temp spool files when a commit throws", async () => {
    const tempDirectory = makeTempDirectory();

    await expect(exportWithFailingCommit(tempDirectory)).rejects.toThrow("bad row");

    expect(spoolDirectories(tempDirectory)).toEqual([]);
  });

  it("is a no-op after a successful export", async () => {
    const tempDirectory = makeTempDirectory();
    const filePath = path.join(tempDirectory, "out.xlsx");
    {
      await using workbook = createWorkbookStream({ tempDirectory });
      const table = await workbook.sheet("S").table("t", { schema });
      await table.commit({ rows: [{ n: 1 }, { n: 2 }] });
      await workbook.writeToFile(filePath);
    }

    expect(spoolDirectories(tempDirectory)).toEqual([]);
    const sheet = unzipWorkbookEntries(fs.readFileSync(filePath)).get("xl/worksheets/sheet1.xml");
    expect(sheet).toContain("<v>2</v>");
  });

  it("leaves an output that already started to finish on its own", async () => {
    const tempDirectory = makeTempDirectory();

    async function respond() {
      await using workbook = createWorkbookStream({ tempDirectory });
      const table = await workbook.sheet("S").table("t", { schema });
      await table.commit({ rows: [{ n: 1 }, { n: 2 }] });
      // Returned from inside the scope, read after the scope has exited.
      return new Response(workbook.toReadableStream());
    }

    const bytes = new Uint8Array(await (await respond()).arrayBuffer());
    const sheet = unzipWorkbookEntries(bytes).get("xl/worksheets/sheet1.xml");
    expect(sheet).toContain("<v>2</v>");
    // The spool is deleted just after the reader sees the end of the stream.
    await vi.waitFor(() => expect(spoolDirectories(tempDirectory)).toEqual([]));
  });
});
