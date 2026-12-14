import report from "../../../../packages/benchmark/artifacts/reports/stream/throughput-2026-12-14.json";

export const exportBenchmark = report;

export function exportMedians(workload: string, metric: "totalMs" | "maxRssMb") {
  function median(variant: "baseline" | "optimized") {
    const values = report.runs
      .filter((run) => run.workload === workload && run.variant === variant)
      .map((run) => run[metric])
      .sort((left, right) => left - right);
    if (!values.length) throw new Error(`Missing ${variant} results for ${workload}`);
    const middle = Math.floor(values.length / 2);
    return values.length % 2 ? values[middle]! : (values[middle - 1]! + values[middle]!) / 2;
  }
  return { baseline: median("baseline"), optimized: median("optimized") };
}
