import { afterEach, describe, expect, it, vi } from "vite-plus/test";

// Simulates a runtime without a filesystem: the Node modules fail to load, as in a browser.
afterEach(() => {
  vi.doUnmock("node:fs/promises");
  vi.doUnmock("node:fs");
  vi.resetModules();
});

async function loadWithoutFilesystem() {
  vi.resetModules();
  const fail = () => {
    throw new Error("Failed to fetch dynamically imported module: node:fs");
  };
  vi.doMock("node:fs/promises", fail);
  vi.doMock("node:fs", fail);
  return await import("../src");
}

describe("outputs that need Node", () => {
  it("explains writeToFile() on the buffered workbook", async () => {
    const { createExcelSchema, createWorkbook } = await loadWithoutFilesystem();
    const schema = createExcelSchema<{ id: number }>().column("id", { accessor: "id" }).build();
    const workbook = createWorkbook();
    workbook.sheet("S").table("t", { schema, rows: [{ id: 1 }] });

    await expect(workbook.writeToFile("/tmp/never.xlsx")).rejects.toThrow(
      /writeToFile\(\) needs a filesystem.*toBlob\(\)/,
    );
  });

  it('points the stream builder\'s default temp storage to tempStorage: "memory"', async () => {
    const { createExcelSchema, createWorkbookStream } = await loadWithoutFilesystem();
    const schema = createExcelSchema<{ id: number }>().column("id", { accessor: "id" }).build();

    await expect(createWorkbookStream().sheet("S").table("t", { schema })).rejects.toThrow(
      /tempStorage: "memory"/,
    );
  });
});
