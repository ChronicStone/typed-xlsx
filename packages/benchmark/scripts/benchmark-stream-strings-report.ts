// Runs benchmark-stream-strings.ts `--runs` times per `strings` mode, each in a fresh Node process,
// and writes the medians and raw results to artifacts/reports/stream/STRINGS_<date>.{md,json}.
// Usage (Node 22.18+, after building typed-xlsx): node scripts/benchmark-stream-strings-report.ts [--runs 5]
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: { runs: { type: "string", default: "5" } } });
const runs = Number(values.runs);
const modes = ["auto", "inline", "shared"] as const;
const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(here, "benchmark-stream-strings.ts");

type Result = { strings: (typeof modes)[number]; peakRssMiB: number; fileMiB: number };
const results: Result[] = [];
// Interleave the modes so a slower period of the machine affects all three alike.
for (let run = 0; run < runs; run += 1) {
  for (const mode of modes) {
    const output = execFileSync(process.execPath, [script, mode], { encoding: "utf8" });
    results.push(JSON.parse(output.trim().split("\n").at(-1)!) as Result);
  }
}

const median = (numbers: number[]) => {
  const sorted = [...numbers].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
};
const summary = modes.map((mode) => {
  const own = results.filter((result) => result.strings === mode);
  const rss = own.map((result) => result.peakRssMiB);
  return {
    strings: mode,
    medianPeakRssMiB: median(rss),
    minPeakRssMiB: Math.min(...rss),
    maxPeakRssMiB: Math.max(...rss),
    fileMiB: median(own.map((result) => result.fileMiB)),
  };
});

const date = new Date().toISOString().slice(0, 10);
const environment = {
  node: process.version,
  platform: `${os.type()} ${os.release()} ${os.arch()}`,
  cpu: os.cpus()[0]?.model ?? "unknown",
  memoryGiB: Math.round(os.totalmem() / 1024 ** 3),
  loadAverage: os.loadavg().map((load) => Number(load.toFixed(2))),
};
const reports = path.join(here, "../artifacts/reports/stream");
await fs.writeFile(
  path.join(reports, `strings-${date}.json`),
  `${JSON.stringify({ date, runs, environment, summary, results }, null, 2)}\n`,
);

const mib = (value: number) => `${value.toFixed(0)} MiB`;
const markdown = `# Stream memory by string mode

Peak resident memory (RSS) and file size of one streamed export, by \`strings\` mode.

- Workload: 1,000,000 rows × 6 columns (two numbers, four strings unique to each row), one table on one sheet, batches of 5,000 rows, \`tempStorage: "file"\`. Source: [benchmark-stream-strings.ts](../../../scripts/benchmark-stream-strings.ts).
- Runs: ${runs} per mode, each in a new Node process, modes interleaved. RSS is the process high-water mark (\`process.resourceUsage().maxRSS\`).
- Machine: ${environment.cpu}, ${environment.memoryGiB} GiB RAM, ${environment.platform}, Node ${environment.node}. Load average at the end: ${environment.loadAverage.join(", ")}.
- Date: ${date}. Raw results: [strings-${date}.json](./strings-${date}.json).

| \`strings\` | Median peak RSS | Min to max | File |
| --- | ---: | ---: | ---: |
${summary
  .map(
    (row) =>
      `| \`"${row.strings}"\` | ${mib(row.medianPeakRssMiB)} | ${mib(row.minPeakRssMiB)} to ${mib(row.maxPeakRssMiB)} | ${row.fileMiB.toFixed(1)} MiB |`,
  )
  .join("\n")}

Regenerate with \`node scripts/benchmark-stream-strings-report.ts\` in \`packages/benchmark\`, after building \`typed-xlsx\`.
`;
await fs.writeFile(path.join(reports, `STRINGS_${date}.md`), markdown);
console.log(markdown);
