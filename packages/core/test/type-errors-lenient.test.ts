import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vite-plus/test";

// A schema that reads tables (`.uses()`) must not be assignable to one that reads none, also in
// projects that turn strictFunctionTypes off (strictNullChecks stays required).
const root = dirname(fileURLToPath(import.meta.url));
const file = join(root, "type-errors-lenient", "uses-annotations.ts");

describe("the .uses() type check without strictFunctionTypes", () => {
  it("still rejects the annotation and the helper parameter", { timeout: 60_000 }, () => {
    const config = ts.getParsedCommandLineOfConfigFile(
      join(root, "..", "tsconfig.json"),
      {},
      {
        ...ts.sys,
        onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
          throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"));
        },
      },
    )!;
    const program = ts.createProgram([file], {
      ...config.options,
      noEmit: true,
      strictFunctionTypes: false,
      strictNullChecks: true,
    });
    const source = program.getSourceFile(file)!;
    const lines = program
      .getSemanticDiagnostics(source)
      .map((diagnostic) => source.getLineAndCharacterOfPosition(diagnostic.start ?? 0).line + 1);
    expect(lines).toEqual([13, 17]);
  });
});
