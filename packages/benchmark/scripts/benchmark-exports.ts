import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: { baseline: { type: "string" }, runs: { type: "string", default: "3" } },
});
if (!values.baseline)
  throw new Error("Pass --baseline pointing to the older packages/core directory");
const repetitions = Number(values.runs);
if (!Number.isSafeInteger(repetitions) || repetitions < 1) throw new Error("Invalid run count");
const baseline = path.resolve(values.baseline);
const optimized = path.resolve(import.meta.dirname, "../../core");
const directory = mkdtempSync(path.join(os.tmpdir(), "xlsx-exports-"));
const variants = ["baseline", "optimized"] as const;
const workloads = [
  { name: "async", args: ["--async"] },
  { name: "dynamic", args: ["--async", "--dynamic"] },
  { name: "accessor", args: ["--async", "--dynamic", "--accessor"] },
  { name: "sync", args: [] },
  { name: "shared", args: ["--strings=shared"], stream: true },
  { name: "inline", args: ["--strings=inline"], stream: true },
  { name: "stacked", args: ["--strings=inline", "--layout=stacked"], stream: true },
  { name: "large", args: ["--strings=inline", "--rows=500000"], stream: true },
];

for (const variant of variants) {
  const root = path.join(directory, variant);
  const pkg = path.join(root, "node_modules/typed-xlsx");
  mkdirSync(pkg, { recursive: true });
  writeFileSync(
    path.join(pkg, "package.json"),
    JSON.stringify({ type: "module", main: "index.js" }),
  );
  const source = variant === "baseline" ? baseline : optimized;
  execFileSync("bun", [
    "build",
    path.join(source, "src/index.ts"),
    "--target=node",
    "--outfile",
    path.join(pkg, "index.js"),
  ]);
  for (const script of ["buffered", "stream-throughput"]) {
    execFileSync("bun", [
      "build",
      path.join(import.meta.dirname, `benchmark-${script}.ts`),
      "--target=node",
      "--external=typed-xlsx",
      "--outfile",
      path.join(root, `${script}.mjs`),
    ]);
  }
}

const runs = [];
for (const workload of workloads) {
  for (let round = 0; round < repetitions; round++) {
    for (const variant of round % 2 ? [...variants].reverse() : variants) {
      const root = path.join(directory, variant);
      const script = workload.stream ? "stream-throughput" : "buffered";
      const output = path.join(root, workload.stream ? workload.name : `${workload.name}.xlsx`);
      const result = execFileSync(
        process.execPath,
        [path.join(root, `${script}.mjs`), ...workload.args, `--output=${output}`],
        { encoding: "utf8" },
      );
      const { outputPath: _outputPath, ...metrics } = JSON.parse(result);
      runs.push({ variant, workload: workload.name, ...metrics });
    }
  }
}
const report = {
  date: new Date().toISOString().slice(0, 10),
  hardware: {
    cpu: os.cpus()[0]?.model,
    memoryGiB: Math.round(os.totalmem() / 1024 ** 3),
    os: os.platform(),
  },
  runtime: `Node ${process.version}`,
  baseline: {
    version: JSON.parse(readFileSync(path.join(baseline, "package.json"), "utf8")).version,
  },
  runs,
};
writeFileSync(path.join(directory, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
console.log(directory);
