import { readdir, readFile, writeFile } from "node:fs/promises";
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
    entry: ["./src/index.ts", "./src/core.ts", "./src/encrypt.ts"],
    fixedExtension: false,
    format: "esm",
    minify: "dce-only",
    outDir: "./build",
    sourcemap: false,
    target: "es2022",
    treeshake: true,
    hooks: {
      // CommonJS projects compiled with `module: node16` or `node18` read the `require` types and
      // load the ESM build through require(esm) (Node 20.19+, 22.12+).
      // Each .d.ts gets a .d.cts twin whose relative imports point at the other twins, so a CommonJS
      // project resolves CommonJS declarations all the way down.
      "build:done": async () => {
        for (const file of await readdir("build")) {
          if (!file.endsWith(".d.ts")) continue;
          const source = await readFile(`build/${file}`, "utf8");
          const cjs = source.replace(/(from\s+["']\.\/[^"']+)\.js(["'])/g, "$1.cjs$2");
          await writeFile(`build/${file.replace(/\.d\.ts$/, ".d.cts")}`, cjs);
        }
      },
    },
  },
  test: {
    include: ["test/**/*.test.ts"],
  },
});
