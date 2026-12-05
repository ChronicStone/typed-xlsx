import { copyFile } from "node:fs/promises";
import { defineConfig } from "vite-plus";

export default defineConfig({
  lint: {
    ignorePatterns: ["build/**", "node_modules/**"],
    options: {
      denyWarnings: true,
      typeAware: false,
      typeCheck: false,
    },
  },
  fmt: {
    ignorePatterns: ["build/**", "node_modules/**"],
  },
  pack: {
    clean: true,
    dts: true,
    entry: ["./src/index.ts"],
    fixedExtension: false,
    format: "esm",
    minify: "dce-only",
    outDir: "./build",
    sourcemap: false,
    target: "es2022",
    treeshake: true,
    hooks: {
      // CommonJS projects compiled with `module: node16` or `node18` read the `require` types and
      // load the ESM build through require(esm) (Node 20.19+, 22.12+). The declarations are the same.
      "build:done": async () => {
        await copyFile("build/index.d.ts", "build/index.d.cts");
      },
    },
  },
  test: {
    include: ["test/**/*.test.ts"],
  },
});
