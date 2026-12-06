import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbookStream } from "../src";

const schema = createExcelSchema<{ id: string }>().column("id", { accessor: "id" }).build();

describe("a stream workbook dropped without dispose()", () => {
  it(
    "closes its spool files and removes its temp directory once collected",
    { timeout: 60_000 },
    () => {
      // A separate runtime, so garbage collection can be forced. Bun runs the TypeScript sources.
      const base = mkdtempSync(join(tmpdir(), "typed-xlsx-abandoned-"));
      const script = join(base, "abandon.ts");
      writeFileSync(
        script,
        `import { createExcelSchema, createWorkbookStream } from ${JSON.stringify(resolve(import.meta.dirname, "../src/index.ts"))};
import { readdirSync } from "node:fs";
const schema = createExcelSchema<{ id: string }>().column("id", { accessor: "id" }).build();
async function handler() {
  const workbook = createWorkbookStream({ tempStorage: "file", tempDirectory: ${JSON.stringify(base)} });
  const table = await workbook.sheet("S").table("t", { schema });
  await table.commit({ rows: [{ id: "a" }] });
  if (readdirSync(${JSON.stringify(base)}).filter((name) => name.startsWith("typed-xlsx-")).length !== 1) throw new Error("no spool directory");
  throw new Error("request failed");
}
await handler().catch(() => undefined);
for (let i = 0; i < 20; i++) { Bun.gc(true); await new Promise((r) => setTimeout(r, 20)); }
console.log(readdirSync(${JSON.stringify(base)}).filter((name) => name.startsWith("typed-xlsx-")).length);
`,
      );
      try {
        const left = execFileSync("bun", [script], { encoding: "utf8" }).trim();
        expect(left).toBe("0");
      } finally {
        rmSync(base, { recursive: true, force: true });
      }
    },
  );
});
describe("reading the output after dispose()", () => {
  it("fails with a clear error that does not show the temp path", async () => {
    const workbook = createWorkbookStream({ tempStorage: "file" });
    const table = await workbook.sheet("S").table("t", { schema });
    await table.commit({ rows: Array.from({ length: 20_000 }, (_, i) => ({ id: `x${i}` })) });
    const reader = workbook.toReadableStream().getReader();
    await reader.read();
    await workbook.dispose();
    const drain = async () => {
      for (;;) if ((await reader.read()).done) return;
    };
    const error = await drain().then(
      () => undefined,
      (caught: unknown) => caught as Error,
    );
    expect(error?.message).toBe(
      "The workbook was disposed while its output was being written. Read the output to the end, or cancel it, before calling dispose().",
    );
    expect(error?.message).not.toContain(tmpdir());
  });
});
