import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbookStream } from "../src";

const schema = createExcelSchema<{ id: string }>().column("id", { accessor: "id" }).build();

/** A Node binary: the one running the tests, else `node` on the PATH. */
function findNode() {
  if (!process.versions.bun && process.versions.node) return process.execPath;
  const found = spawnSync("node", ["--version"], { encoding: "utf8" });
  return found.status === 0 ? "node" : undefined;
}
const NODE = findNode();

describe("a stream workbook dropped without dispose()", () => {
  // The bug was Node's: an open FileHandle closed by garbage collection ends the process on Node
  // 26 (ERR_INVALID_STATE). So the scenario runs in a real Node child, with forced collection, on
  // the sources bundled to plain JavaScript.
  it.skipIf(!NODE)(
    `leaves the Node process alive and no temp directory once collected${NODE ? "" : " (skipped: no Node binary found)"}`,
    { timeout: 60_000 },
    () => {
      const base = mkdtempSync(join(tmpdir(), "typed-xlsx-abandoned-"));
      try {
        const bundle = join(base, "typed-xlsx.mjs");
        execFileSync("bun", [
          "build",
          resolve(import.meta.dirname, "../src/index.ts"),
          "--target=node",
          "--format=esm",
          `--outfile=${bundle}`,
        ]);
        const spools = join(base, "spools");
        const script = join(base, "abandon.mjs");
        writeFileSync(
          script,
          `import { readdirSync, mkdirSync } from "node:fs";
import { createExcelSchema, createWorkbookStream } from ${JSON.stringify(bundle)};
const spools = ${JSON.stringify(spools)};
mkdirSync(spools, { recursive: true });
const left = () => readdirSync(spools).filter((name) => name.startsWith("typed-xlsx-")).length;
const schema = createExcelSchema().column("id", { accessor: "id" }).build();
async function handler() {
  const workbook = createWorkbookStream({ tempStorage: "file", tempDirectory: spools });
  const table = await workbook.sheet("S").table("t", { schema });
  await table.commit({ rows: [{ id: "a" }] });
  if (left() !== 1) throw new Error("no spool directory");
  throw new Error("request failed");
}
await handler().catch(() => undefined);
for (let i = 0; i < 20; i++) { globalThis.gc(); await new Promise((r) => setTimeout(r, 20)); }
console.log(left());
`,
        );
        const run = spawnSync(NODE!, ["--expose-gc", script], { encoding: "utf8" });
        expect(run.stderr).toBe("");
        expect(run.status).toBe(0);
        expect(run.stdout.trim()).toBe("0");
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
