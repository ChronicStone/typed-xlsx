<script setup lang="ts">
/**
 * A data bar or an icon from a conditional format, drawn inside one cell the way Excel draws it:
 * the bar behind the value, the icon at the cell's left edge.
 */
import { computed } from "vue";
import type { PreviewCellVisual } from "typed-xlsx-examples";

const props = defineProps<{ vis: PreviewCellVisual }>();

const RED = "#d9433b";
const YELLOW = "#f2b51d";
const GREEN = "#3a9b48";
const GRAY = "#808080";
const BLACK = "#2b2b2b";
const PINK = "#f4a3a0";

type Glyph =
  | { kind: "arrow"; dir: number; color: string }
  | { kind: "dot"; color: string; rim?: boolean }
  | { kind: "flag"; color: string }
  | { kind: "sign"; shape: "diamond" | "triangle" | "circle"; color: string }
  | { kind: "symbol"; mark: "x" | "!" | "check"; color: string; circled: boolean }
  | { kind: "star"; fill: 0 | 0.5 | 1 }
  | { kind: "triangle"; dir: "up" | "flat" | "down"; color: string }
  | { kind: "bars"; on: number; of: number }
  | { kind: "quarter"; fill: number }
  | { kind: "boxes"; on: number };

/** Each set's icons, lowest first. Arrow `dir` is degrees: -90 down, 0 right, 90 up. */
function glyphs(set: string): Glyph[] {
  const arrows = (dirs: number[], colors: string[]) =>
    dirs.map((dir, i) => ({ kind: "arrow" as const, dir, color: colors[i]! }));
  switch (set) {
    case "3Arrows":
      return arrows([-90, 0, 90], [RED, YELLOW, GREEN]);
    case "3ArrowsGray":
      return arrows([-90, 0, 90], [GRAY, GRAY, GRAY]);
    case "4Arrows":
      return arrows([-90, -45, 45, 90], [RED, YELLOW, YELLOW, GREEN]);
    case "4ArrowsGray":
      return arrows([-90, -45, 45, 90], [GRAY, GRAY, GRAY, GRAY]);
    case "5Arrows":
      return arrows([-90, -45, 0, 45, 90], [RED, YELLOW, YELLOW, YELLOW, GREEN]);
    case "5ArrowsGray":
      return arrows([-90, -45, 0, 45, 90], [GRAY, GRAY, GRAY, GRAY, GRAY]);
    case "3TrafficLights2":
      return [RED, YELLOW, GREEN].map((color) => ({ kind: "dot", color, rim: true }));
    case "4TrafficLights":
      return [BLACK, RED, YELLOW, GREEN].map((color) => ({ kind: "dot", color }));
    case "4RedToBlack":
      return [BLACK, GRAY, PINK, RED].map((color) => ({ kind: "dot", color }));
    case "3Flags":
      return [RED, YELLOW, GREEN].map((color) => ({ kind: "flag", color }));
    case "3Signs":
      return [
        { kind: "sign", shape: "diamond", color: RED },
        { kind: "sign", shape: "triangle", color: YELLOW },
        { kind: "sign", shape: "circle", color: GREEN },
      ];
    case "3Symbols":
    case "3Symbols2": {
      const circled = set === "3Symbols";
      return [
        { kind: "symbol", mark: "x", color: RED, circled },
        { kind: "symbol", mark: "!", color: YELLOW, circled },
        { kind: "symbol", mark: "check", color: GREEN, circled },
      ];
    }
    case "3Stars":
      return [0, 0.5, 1].map((fill) => ({ kind: "star", fill: fill as 0 | 0.5 | 1 }));
    case "3Triangles":
      return [
        { kind: "triangle", dir: "down", color: RED },
        { kind: "triangle", dir: "flat", color: YELLOW },
        { kind: "triangle", dir: "up", color: GREEN },
      ];
    case "4Rating":
      return [1, 2, 3, 4].map((on) => ({ kind: "bars", on, of: 4 }));
    case "5Rating":
      return [0, 1, 2, 3, 4].map((on) => ({ kind: "bars", on, of: 4 }));
    case "5Quarters":
      return [0, 0.25, 0.5, 0.75, 1].map((fill) => ({ kind: "quarter", fill }));
    case "5Boxes":
      return [0, 1, 2, 3, 4].map((on) => ({ kind: "boxes", on }));
    default:
      return [RED, YELLOW, GREEN].map((color) => ({ kind: "dot", color }));
  }
}

const glyph = computed(() => {
  const icon = props.vis.icon;
  if (!icon) return null;
  const list = glyphs(icon.set);
  return list[Math.min(icon.i, list.length - 1)] ?? null;
});

const barStyle = computed(() => {
  const bar = props.vis.bar;
  if (!bar) return null;
  return {
    left: `calc(2px + (100% - 4px) * ${bar.x0})`,
    width: `calc((100% - 4px) * ${bar.x1 - bar.x0})`,
    background: bar.g ? `linear-gradient(90deg, ${bar.c}, ${bar.c}22)` : `${bar.c}cc`,
    borderColor: bar.c,
  };
});
const axisStyle = computed(() =>
  props.vis.bar?.axis != null ? { left: `calc(2px + (100% - 4px) * ${props.vis.bar.axis})` } : null,
);

/** Star path, 5 points, in a 16-unit box. */
const STAR =
  "M8 1.6l1.95 4.1 4.45.55-3.27 3.08.84 4.42L8 11.6l-3.97 2.15.84-4.42L1.6 6.25l4.45-.55z";
</script>

<template>
  <span v-if="barStyle" class="xv-bar" :style="barStyle" aria-hidden="true" />
  <span v-if="axisStyle" class="xv-axis" :style="axisStyle" aria-hidden="true" />
  <svg v-if="glyph" class="xv-icon" viewBox="0 0 16 16" aria-hidden="true">
    <g v-if="glyph.kind === 'arrow'" :transform="`rotate(${-glyph.dir} 8 8)`">
      <path
        d="M2.5 8h9M8.2 3.8L12.4 8l-4.2 4.2"
        :stroke="glyph.color"
        stroke-width="2.6"
        fill="none"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </g>
    <circle
      v-else-if="glyph.kind === 'dot'"
      cx="8"
      cy="8"
      r="6"
      :fill="glyph.color"
      :stroke="glyph.rim ? '#1f2937' : 'none'"
      :stroke-width="glyph.rim ? 1.4 : 0"
    />
    <g v-else-if="glyph.kind === 'flag'">
      <path d="M3.5 2v12.5" stroke="#4b5563" stroke-width="1.4" />
      <path d="M4.2 2.4h9l-2.4 3.1 2.4 3.1h-9z" :fill="glyph.color" />
    </g>
    <path
      v-else-if="glyph.kind === 'sign' && glyph.shape === 'diamond'"
      d="M8 1.5L14.5 8 8 14.5 1.5 8z"
      :fill="glyph.color"
    />
    <path
      v-else-if="glyph.kind === 'sign' && glyph.shape === 'triangle'"
      d="M8 2l6.6 11.5H1.4z"
      :fill="glyph.color"
    />
    <circle v-else-if="glyph.kind === 'sign'" cx="8" cy="8" r="6.3" :fill="glyph.color" />
    <g v-else-if="glyph.kind === 'symbol'">
      <circle v-if="glyph.circled" cx="8" cy="8" r="7" :fill="glyph.color" />
      <path
        v-if="glyph.mark === 'x'"
        d="M5 5l6 6M11 5l-6 6"
        :stroke="glyph.circled ? '#fff' : glyph.color"
        stroke-width="2.2"
        stroke-linecap="round"
      />
      <path
        v-else-if="glyph.mark === '!'"
        d="M8 3.6v5.4M8 11.6v.6"
        :stroke="glyph.circled ? '#fff' : glyph.color"
        stroke-width="2.4"
        stroke-linecap="round"
      />
      <path
        v-else
        d="M4.2 8.4l2.6 2.6 5-5.4"
        :stroke="glyph.circled ? '#fff' : glyph.color"
        stroke-width="2.2"
        fill="none"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </g>
    <g v-else-if="glyph.kind === 'star'">
      <defs>
        <clipPath id="xv-half"><rect x="0" y="0" width="8" height="16" /></clipPath>
      </defs>
      <path :d="STAR" fill="#fff" stroke="#e0a100" stroke-width="1" />
      <path
        v-if="glyph.fill"
        :d="STAR"
        fill="#f2b51d"
        :clip-path="glyph.fill === 0.5 ? 'url(#xv-half)' : undefined"
      />
    </g>
    <path
      v-else-if="glyph.kind === 'triangle' && glyph.dir === 'up'"
      d="M8 3l5.5 9h-11z"
      :fill="glyph.color"
    />
    <path
      v-else-if="glyph.kind === 'triangle' && glyph.dir === 'down'"
      d="M8 13l5.5-9h-11z"
      :fill="glyph.color"
    />
    <rect
      v-else-if="glyph.kind === 'triangle'"
      x="3"
      y="6.6"
      width="10"
      height="2.8"
      :fill="glyph.color"
    />
    <g v-else-if="glyph.kind === 'bars'">
      <rect
        v-for="k in 4"
        :key="k"
        :x="1 + (k - 1) * 3.7"
        :y="13 - k * 2.8"
        width="2.6"
        :height="k * 2.8 + 1"
        :fill="k <= glyph.on ? '#2f6db5' : '#d1d5db'"
      />
    </g>
    <g v-else-if="glyph.kind === 'quarter'">
      <circle cx="8" cy="8" r="6.2" fill="#fff" stroke="#2b2b2b" stroke-width="1.2" />
      <circle v-if="glyph.fill === 1" cx="8" cy="8" r="6.2" fill="#2b2b2b" />
      <path
        v-else-if="glyph.fill > 0"
        :d="`M8 8V1.8A6.2 6.2 0 ${glyph.fill > 0.5 ? 1 : 0} 1 ${8 + 6.2 * Math.sin(glyph.fill * 2 * Math.PI)} ${8 - 6.2 * Math.cos(glyph.fill * 2 * Math.PI)}z`"
        fill="#2b2b2b"
      />
    </g>
    <g v-else-if="glyph.kind === 'boxes'">
      <rect
        v-for="k in 4"
        :key="k"
        :x="k % 2 ? 2 : 8.6"
        :y="k <= 2 ? 2 : 8.6"
        width="5.4"
        height="5.4"
        :fill="k <= glyph.on ? '#2f6db5' : '#d1d5db'"
      />
    </g>
  </svg>
</template>

<style scoped>
.xv-bar {
  position: absolute;
  top: 3px;
  bottom: 3px;
  border: 1px solid;
  pointer-events: none;
}
.xv-axis {
  position: absolute;
  top: 1px;
  bottom: 1px;
  border-left: 1px dashed #1f2937;
  pointer-events: none;
}
.xv-icon {
  position: relative;
  flex: none;
  width: 15px;
  height: 15px;
  align-self: center;
  margin-right: auto;
}
</style>
