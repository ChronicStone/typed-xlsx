// Tests the package as users get it: packs the built package, installs the tarball into a
// temp project, type-checks a consumer file against the bundled .d.ts, and runs a plain
// JavaScript consumer.
//
// Usage: node scripts/smoke-packed.mjs [typescript-version] [--runtime=node|bun|deno]
// Run `bun run build` first.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const packageDir = resolve(fileURLToPath(new URL("..", import.meta.url)));
const fixtureDir = join(packageDir, "scripts", "smoke-packed");
const args = process.argv.slice(2);
const runtime = args.find((arg) => arg.startsWith("--runtime="))?.slice(10) ?? "node";
const typescript = args.find((arg) => !arg.startsWith("--")) ?? "latest";
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const npx = process.platform === "win32" ? "npx.cmd" : "npx";

function run(label, command, commandArgs, cwd) {
  console.log(`... ${label}`);
  try {
    execFileSync(command, commandArgs, { cwd, stdio: ["ignore", "inherit", "inherit"] });
  } catch (error) {
    console.error(`FAIL ${label}`);
    throw error;
  }
  console.log(`ok  ${label}`);
}

// --ignore-scripts: prepack would rewrite the tracked packages/core/README.md and rebuild.
const packOutput = execFileSync(npm, ["pack", "--json", "--ignore-scripts"], {
  cwd: packageDir,
  encoding: "utf8",
  stdio: ["ignore", "pipe", "inherit"],
});
const packed = JSON.parse(packOutput)[0];
const tarballName = packed.filename;
// npm takes the LICENSE from the package folder only.
if (!packed.files.some((file) => file.path === "LICENSE")) {
  throw new Error("The packed package has no LICENSE file.");
}
console.log("ok  LICENSE is in the package");
const tarball = join(packageDir, tarballName);
const workdir = mkdtempSync(join(tmpdir(), "typed-xlsx-smoke-"));

try {
  writeFileSync(
    join(workdir, "package.json"),
    JSON.stringify({ name: "typed-xlsx-smoke", private: true, type: "module" }),
  );
  copyFileSync(join(fixtureDir, "smoke.ts"), join(workdir, "smoke.ts"));
  copyFileSync(join(fixtureDir, "smoke.mjs"), join(workdir, "smoke.mjs"));
  copyFileSync(join(fixtureDir, "smoke-browser.ts"), join(workdir, "smoke-browser.ts"));
  copyFileSync(join(fixtureDir, "smoke-cjs.cts"), join(workdir, "smoke-cjs.cts"));
  copyFileSync(join(fixtureDir, "smoke-require.cjs"), join(workdir, "smoke-require.cjs"));
  copyFileSync(join(fixtureDir, "smoke-node10.ts"), join(workdir, "smoke-node10.ts"));
  copyFileSync(join(fixtureDir, "smoke-pivot-dates.ts"), join(workdir, "smoke-pivot-dates.ts"));
  copyFileSync(join(fixtureDir, "smoke-declaration.ts"), join(workdir, "smoke-declaration.ts"));
  writeFileSync(
    join(workdir, "tsconfig.browser.json"),
    JSON.stringify({
      compilerOptions: {
        noEmit: true,
        strict: true,
        // Checks build/index.d.ts itself: it must not need @types/node.
        skipLibCheck: false,
        module: "esnext",
        moduleResolution: "bundler",
        target: "es2022",
        lib: ["es2022", "dom"],
        types: [],
      },
      files: ["smoke-browser.ts"],
    }),
  );

  run(
    `install ${tarballName}, @types/node and typescript@${typescript}`,
    npm,
    [
      "install",
      "--no-audit",
      "--no-fund",
      tarball,
      `typescript@${typescript}`,
      // For smoke.ts, which checks that Node values fit the Node-facing signatures.
      "@types/node@20",
    ],
    workdir,
  );
  console.log(`    installed: ${readdirSync(join(workdir, "node_modules")).join(", ")}`);

  run(
    `tsc --strict on smoke.ts (typescript@${typescript})`,
    npx,
    [
      "tsc",
      "--noEmit",
      "--strict",
      "--module",
      "nodenext",
      "--moduleResolution",
      "nodenext",
      "--target",
      "es2022",
      // TypeScript 6 includes no ambient @types packages by default.
      "--types",
      "node",
      "smoke.ts",
    ],
    workdir,
  );

  run(
    `tsc on smoke-browser.ts with lib.dom and no @types/node (typescript@${typescript})`,
    npx,
    ["tsc", "-p", "tsconfig.browser.json"],
    workdir,
  );

  run(
    `tsc on smoke-cjs.cts with module node16 (typescript@${typescript})`,
    npx,
    [
      "tsc",
      "--noEmit",
      "--strict",
      "--module",
      "node16",
      "--moduleResolution",
      "node16",
      "--target",
      "es2022",
      "--types",
      "node",
      "smoke-cjs.cts",
    ],
    workdir,
  );

  // Older TypeScript versions, each installed in its own folder: `npx -p typescript@x tsc` would
  // run the workdir's own TypeScript instead.
  const oldTypescripts = ["5.7.3", "5.9.3"];
  const tscOf = (version) => {
    const dir = join(workdir, `typescript-${version}`);
    mkdirSync(dir);
    writeFileSync(join(dir, "package.json"), JSON.stringify({ private: true }));
    run(
      `install typescript@${version}`,
      npm,
      ["install", "--no-audit", "--no-fund", `typescript@${version}`],
      dir,
    );
    return join(dir, "node_modules", "typescript", "bin", "tsc");
  };
  const tscByVersion = Object.fromEntries(
    oldTypescripts.map((version) => [version, tscOf(version)]),
  );
  const strictCheck = [
    "--noEmit",
    "--strict",
    "--module",
    "nodenext",
    "--moduleResolution",
    "nodenext",
    "--target",
    "es2022",
    "--types",
    "node",
  ];

  for (const version of [...oldTypescripts, typescript]) {
    const tsc = tscByVersion[version];
    run(
      `tsc on smoke-pivot-dates.ts (typescript@${version})`,
      tsc ? "node" : npx,
      [...(tsc ? [tsc] : ["tsc"]), ...strictCheck, "smoke-pivot-dates.ts"],
      workdir,
    );
  }

  // A library that exports a workbook, schemas, a column set, blocks and table handles emits its
  // declarations on every supported TypeScript (no TS4023, TS4094 or TS7056).
  const declarationCheck = [
    "--strict",
    "--declaration",
    "--emitDeclarationOnly",
    "--outDir",
    "declarations",
    "--module",
    "nodenext",
    "--moduleResolution",
    "nodenext",
    "--target",
    "es2022",
    "--types",
    "node",
  ];
  for (const version of [...oldTypescripts, typescript]) {
    const tsc = tscByVersion[version];
    run(
      `declaration emit of smoke-declaration.ts (typescript@${version})`,
      tsc ? "node" : npx,
      [...(tsc ? [tsc] : ["tsc"]), ...declarationCheck, "smoke-declaration.ts"],
      workdir,
    );
  }

  // exactOptionalPropertyTypes, with the shipped .d.ts checked too.
  run(
    `tsc with exactOptionalPropertyTypes and skipLibCheck: false (typescript@${typescript})`,
    npx,
    [
      "tsc",
      ...strictCheck,
      "--exactOptionalPropertyTypes",
      "--skipLibCheck",
      "false",
      "smoke-declaration.ts",
    ],
    workdir,
  );

  // The documented requirement: without strictNullChecks, the option checks cannot work.
  console.log("... tsc without strictNullChecks fails, as documented");
  let lenientPassed = false;
  try {
    execFileSync(
      npx,
      ["tsc", ...strictCheck, "--strictNullChecks", "false", "smoke-declaration.ts"],
      { cwd: workdir, stdio: "ignore" },
    );
    lenientPassed = true;
  } catch {
    // Expected.
  }
  if (lenientPassed) {
    throw new Error(
      "smoke-declaration.ts compiled without strictNullChecks: update the docs, which say it is required.",
    );
  }
  console.log("ok  tsc without strictNullChecks fails, as documented");

  // TypeScript 6 deprecates node10 resolution, so it is checked with the last 5.x, which still
  // resolves it like many older projects do.
  run(
    "tsc on smoke-node10.ts with moduleResolution node10 (typescript@5.9.3)",
    "node",
    [
      tscByVersion["5.9.3"],
      "--noEmit",
      "--strict",
      "--module",
      "commonjs",
      "--moduleResolution",
      "node10",
      "--target",
      "es2022",
      "--types",
      "node",
      "smoke-node10.ts",
    ],
    workdir,
  );

  const runner = {
    node: ["node", ["smoke.mjs"]],
    bun: ["bun", ["smoke.mjs"]],
    deno: ["deno", ["run", "-A", "smoke.mjs"]],
  }[runtime];
  if (!runner) throw new Error(`Unknown runtime "${runtime}". Use node, bun or deno.`);
  run(`run smoke.mjs with ${runtime}`, runner[0], runner[1], workdir);
  if (runtime === "node") {
    run("require() the package from CommonJS", "node", ["smoke-require.cjs"], workdir);
  }

  console.log("smoke:packed passed");
} finally {
  rmSync(workdir, { recursive: true, force: true });
  rmSync(tarball, { force: true });
}
