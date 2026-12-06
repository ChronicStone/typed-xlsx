import { rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vite-plus/test";

// The names each entry exports, values and types. A name that disappears is a breaking change; a
// name that appears should be one users need. The snapshot makes both visible in review.

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "src");
const entries = ["index.ts", "core.ts", "encrypt.ts"];

function exportedNames(program: ts.Program, file: string) {
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(file)!;
  const symbol = checker.getSymbolAtLocation(source)!;
  return checker
    .getExportsOfModule(symbol)
    .map((exported) => {
      const target =
        exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
      const kind = target.flags & ts.SymbolFlags.Value ? "value" : "type";
      return `${kind} ${exported.getName()}`;
    })
    .sort();
}

describe("export surface", () => {
  const program = ts.createProgram(
    entries.map((entry) => join(root, entry)),
    {
      strict: true,
      noEmit: true,
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
      target: ts.ScriptTarget.ES2022,
      types: ["node"],
    },
  );

  it.each(entries)("%s", { timeout: 60_000 }, async (entry) => {
    const names = exportedNames(program, join(root, entry));
    await expect(`${names.join("\n")}\n`).toMatchFileSnapshot(
      join(root, "..", "test", "__snapshots__", `exports-${entry.replace(/\.ts$/, "")}.txt`),
    );
  });

  it("offers the types users annotate their own helpers with", () => {
    const names = new Set(
      exportedNames(program, join(root, "index.ts")).map((name) => name.split(" ")[1]),
    );
    for (const name of [
      "IconSetInput",
      "IconSetName",
      "TableGroupBy",
      "StreamTableGroupBy",
      "RowGroupLevel",
      "RowGroupStyles",
      "RowGroupLabelContext",
      "SchemaRowsDefinition",
      "RowStyleContext",
      "ColumnPlacement",
      "SheetPlace",
      "BlockShape",
      "BlockFormula",
      "ChartTableShape",
      "GroupedChartTableShape",
      "SchemaBuilder",
      "ColumnSetLike",
    ]) {
      expect(names.has(name), name).toBe(true);
    }
  });

  it("re-exports every type of typed-xlsx from typed-xlsx/core", { timeout: 60_000 }, () => {
    // `export type * from "./index"`: the checker does not list those, so a file imports them all.
    const types = exportedNames(program, join(root, "index.ts"))
      .filter((name) => name.startsWith("type "))
      .map((name) => name.slice(5));
    const probe = join(root, "..", "test", ".core-types-probe.ts");
    writeFileSync(probe, `export type { ${types.join(", ")} } from "../src/core";\n`);
    try {
      const coreProgram = ts.createProgram([probe], {
        strict: true,
        noEmit: true,
        module: ts.ModuleKind.NodeNext,
        moduleResolution: ts.ModuleResolutionKind.NodeNext,
        target: ts.ScriptTarget.ES2022,
        types: ["node"],
      });
      const missing = ts
        .getPreEmitDiagnostics(coreProgram, coreProgram.getSourceFile(probe))
        .filter((diagnostic) => diagnostic.code === 2305)
        .map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"));
      expect(missing).toEqual([]);
    } finally {
      rmSync(probe, { force: true });
    }
  });
});
