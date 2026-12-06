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

  it('explains tempStorage: "file" where node:fs cannot load', async () => {
    const { createExcelSchema, createWorkbookStream } = await loadWithoutFilesystem();
    const schema = createExcelSchema<{ id: number }>().column("id", { accessor: "id" }).build();

    await expect(
      createWorkbookStream({ tempStorage: "file" }).sheet("S").table("t", { schema }),
    ).rejects.toThrow(/tempStorage: "file" needs node:fs.*tempStorage: "memory"/);
  });

  it("keeps rows in memory by default where the runtime has no node:fs", async () => {
    vi.stubGlobal("process", { ...process, getBuiltinModule: () => undefined });
    try {
      const { createExcelSchema, createWorkbookStream } = await loadWithoutFilesystem();
      const schema = createExcelSchema<{ id: number }>().column("id", { accessor: "id" }).build();
      const workbook = createWorkbookStream();
      const table = await workbook.sheet("S").table("t", { schema });
      await table.commit({ rows: [{ id: 1 }] });
      const bytes = await new Response(workbook.toReadableStream()).arrayBuffer();
      expect(bytes.byteLength).toBeGreaterThan(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
