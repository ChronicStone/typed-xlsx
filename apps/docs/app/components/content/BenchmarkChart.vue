<script setup lang="ts">
import { computed, ref } from "vue";
import { exportBenchmark, exportMedians } from "../../utils/export-benchmarks";
import historical from "../../../../../packages/benchmark/artifacts/reports/stream/throughput-2026-09-22.json";

const props = withDefaults(defineProps<{ metric?: "time" | "rss" | "app"; caption?: string }>(), {
  metric: "time",
});
const report = computed(() => (props.metric === "app" ? historical : exportBenchmark));
const WORKLOADS = [
  { key: "shared", label: "200k rows, shared strings" },
  { key: "inline", label: "200k rows, inline strings" },
  { key: "stacked", label: "200k rows, stacked layout" },
  { key: "large", label: "500k rows, inline strings" },
] as const;

const SERIES = [
  { key: "baseline", label: exportBenchmark.baseline.version, color: "var(--bc-1)" },
  { key: "optimized", label: "Updated writer", color: "var(--bc-2)" },
] as const;

const pairs = computed(() => {
  const scale = props.metric === "time" ? 1000 : 1;
  return WORKLOADS.map(({ key, label }) => {
    const { baseline, optimized } = exportMedians(
      key,
      props.metric === "time" ? "totalMs" : "maxRssMb",
    );
    return { label, baseline: baseline / scale, optimized: optimized / scale };
  });
});
function memoryDelta(baseline: number, optimized: number) {
  const change = Math.round((optimized / baseline - 1) * 100);
  return change === 0
    ? "Same peak RSS"
    : `${Math.abs(change)}% ${change > 0 ? "more" : "less"} memory`;
}
const unit = computed(() => (props.metric === "time" ? "s" : "MiB"));
const fmt = (v: number) => (props.metric === "time" ? v.toFixed(2) : Math.round(v).toString());
const max = computed(() => Math.max(...pairs.value.flatMap((p) => [p.baseline, p.optimized]), 1));
const step = computed(() => (props.metric === "time" ? 2 : 100));
const axisMax = computed(() => Math.ceil(max.value / step.value) * step.value);
const ticks = computed(() =>
  Array.from({ length: axisMax.value / step.value + 1 }, (_, i) => i * step.value),
);
const pct = (v: number) => `${(v / axisMax.value) * 100}%`;

/* application export, stacked by phase */
const PHASES = [
  { key: "fetch", label: "Fetch records", color: "var(--bc-1)" },
  { key: "commit", label: "Commit XLSX rows", color: "var(--bc-3)" },
  { key: "finalize", label: "Finalize", color: "var(--bc-4)" },
] as const;
const app = computed(() => {
  return (["baseline", "optimized"] as const).map((v) => {
    const t = historical.application.timingsMs[v];
    const segments = PHASES.map((p) => ({ ...p, s: t[p.key] / 1000 }));
    const other = (t.job - t.fetch - t.commit - t.finalize) / 1000;
    return {
      key: v,
      label: v === "baseline" ? historical.baseline.version : "4.2.1",
      segments,
      other,
      job: t.job / 1000,
    };
  });
});
const appMax = computed(() => Math.ceil(Math.max(...app.value.map((a) => a.job), 1) / 10) * 10);

const hover = ref<string | null>(null);
</script>

<template>
  <figure v-if="report" class="bc not-prose">
    <div class="bc-frame">
      <template v-if="metric !== 'app'">
        <div class="bc-head">
          <span class="bc-title"
            >{{ metric === "time" ? "Total export time" : "Peak memory (RSS)" }}, lower is
            better</span
          >
          <span class="bc-legend">
            <span v-for="s in SERIES" :key="s.key"
              ><i :style="{ background: s.color }" />{{ s.label }}</span
            >
          </span>
        </div>
        <div class="bc-plot">
          <div class="bc-grid" aria-hidden="true">
            <span v-for="t in ticks" :key="t" :style="{ left: pct(t) }" />
          </div>
          <div
            v-for="p in pairs"
            :key="p.label"
            class="bc-row"
            @mouseenter="hover = p.label"
            @mouseleave="hover = null"
          >
            <span class="bc-label">{{ p.label }}</span>
            <div class="bc-bars">
              <div v-for="s in SERIES" :key="s.key" class="bc-bar-line">
                <span class="bc-bar" :style="{ width: pct(p[s.key]), background: s.color }" />
                <span class="bc-val">{{ fmt(p[s.key]) }} {{ unit }}</span>
              </div>
            </div>
            <div v-if="hover === p.label" class="bc-tip" role="status">
              <b>{{ p.label }}</b>
              <span>{{ SERIES[0].label }}: {{ fmt(p.baseline) }} {{ unit }}</span>
              <span>{{ SERIES[1].label }}: {{ fmt(p.optimized) }} {{ unit }}</span>
              <span class="d">{{
                metric === "time"
                  ? `${(p.baseline / p.optimized).toFixed(1)}× faster`
                  : memoryDelta(p.baseline, p.optimized)
              }}</span>
            </div>
          </div>
          <div class="bc-axis" aria-hidden="true">
            <span v-for="t in ticks" :key="t" :style="{ left: pct(t) }"
              >{{ t }}{{ unit === "s" ? " s" : "" }}</span
            >
          </div>
        </div>
      </template>
      <template v-else>
        <div class="bc-head">
          <span class="bc-title"
            >Real export of {{ historical.application.rows.toLocaleString("en-US") }} rows ×
            {{ historical.application.columns }} columns, whole job</span
          >
          <span class="bc-legend">
            <span v-for="p in PHASES" :key="p.key"
              ><i :style="{ background: p.color }" />{{ p.label }}</span
            >
          </span>
        </div>
        <div class="bc-plot">
          <div v-for="a in app" :key="a.key" class="bc-row app">
            <span class="bc-label">{{ a.label }}</span>
            <div class="bc-stack">
              <span
                v-for="seg in a.segments"
                :key="seg.key"
                class="seg"
                :style="{ width: `${(seg.s / appMax) * 100}%`, background: seg.color }"
                :title="`${seg.label}: ${seg.s.toFixed(1)} s`"
              />
              <span class="bc-val">{{ a.job.toFixed(1) }} s</span>
            </div>
          </div>
        </div>
      </template>
    </div>
    <figcaption>
      {{
        caption ??
        `${report.hardware.cpu}, ${report.hardware.memoryGiB} GiB, ${report.runtime}. Measured ${report.date}.`
      }}
    </figcaption>
  </figure>
</template>

<style scoped>
.bc {
  margin: 1.75rem 0;
  /* categorical slots validated for both docs surfaces (dataviz palette: blue, green, orange, aqua) */
  --bc-1: #2a78d6;
  --bc-2: #008300;
  --bc-3: #eb6834;
  --bc-4: #1baf7a;
}
:global(.dark) .bc {
  --bc-1: #3987e5;
  --bc-2: #008300;
  --bc-3: #d95926;
  --bc-4: #199e70;
}
.bc-frame {
  padding: 18px 20px 14px;
  border: 1px solid var(--ui-border);
  border-radius: 10px;
  background: color-mix(in oklab, var(--ui-bg-elevated) 70%, transparent);
}
.bc-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px 20px;
  margin-bottom: 14px;
}
.bc-title {
  font-weight: 650;
  color: var(--ui-text-highlighted);
}
.bc-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  font: 500 12px/1.4 var(--font-mono);
  color: var(--ui-text-toned);
}
.bc-legend span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.bc-legend i {
  width: 10px;
  height: 10px;
  border-radius: 2px;
}
.bc-plot {
  position: relative;
  --label-w: 190px;
}
.bc-grid,
.bc-axis {
  position: absolute;
  left: var(--label-w);
  right: 64px;
}
.bc-grid {
  top: 0;
  bottom: 20px;
}
.bc-grid span {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 1px;
  background: var(--ui-border-muted);
}
.bc-row {
  position: relative;
  display: grid;
  grid-template-columns: var(--label-w) minmax(0, 1fr);
  align-items: center;
  padding: 8px 0;
}
.bc-label {
  font-size: 0.86rem;
  color: var(--ui-text-toned);
  padding-right: 12px;
}
.bc-bars {
  position: relative;
  display: grid;
  gap: 3px;
  margin-right: 64px;
}
.bc-bar-line {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 14px;
}
.bc-bar {
  flex-shrink: 0;
  height: 14px;
  border-radius: 0 4px 4px 0;
}
.bc-val {
  font: 500 11.5px/1 var(--font-mono);
  color: var(--ui-text-toned);
  white-space: nowrap;
}
.bc-axis {
  position: relative;
  height: 20px;
  margin-left: var(--label-w);
  left: 0;
  margin-right: 64px;
}
.bc-axis span {
  position: absolute;
  top: 6px;
  transform: translateX(-50%);
  font: 500 10.5px/1 var(--font-mono);
  color: var(--ui-text-muted);
  white-space: nowrap;
}
.bc-tip {
  position: absolute;
  z-index: 3;
  right: 0;
  top: 50%;
  transform: translateY(-50%);
  display: grid;
  gap: 2px;
  padding: 8px 10px;
  border: 1px solid var(--ui-border-accented);
  border-radius: 6px;
  background: var(--ui-bg);
  box-shadow: 0 12px 30px -16px rgba(0, 0, 0, 0.5);
  font: 500 11.5px/1.4 var(--font-mono);
  color: var(--ui-text);
  pointer-events: none;
}
.bc-tip b {
  font-family: var(--font-sans);
  color: var(--ui-text-highlighted);
}
.bc-tip .d {
  color: var(--ui-primary);
}
.bc-row.app {
  padding: 10px 0;
}
.bc-stack {
  display: flex;
  align-items: center;
  gap: 2px;
  height: 18px;
}
.seg {
  height: 18px;
}
.seg:last-of-type {
  border-radius: 0 4px 4px 0;
}
.bc-stack .bc-val {
  margin-left: 8px;
}
figcaption {
  margin: 10px 2px 0;
  font-size: 0.85rem;
  color: var(--ui-text-muted);
}
@media (max-width: 640px) {
  .bc-plot {
    --label-w: 110px;
  }
  .bc-label {
    font-size: 0.78rem;
  }
  .bc-axis span:not(:first-child):not(:nth-child(3)):not(:last-child) {
    display: none;
  }
}
</style>
