<script setup lang="ts">
/**
 * A sheet of a real generated example workbook, drawn like the playground, for the changelog.
 * The workbook comes from packages/examples/showcase/<artifact>, built from the code beside it.
 */
import { computed, onMounted, ref } from "vue";
import XlsxSheet from "../playground/XlsxSheet.vue";
import { loadWorkbookPreview } from "../playground/xlsx";
import type { PreviewSheet } from "typed-xlsx-examples";

const props = withDefaults(
  defineProps<{
    artifact: string;
    sheet?: string;
    zoom?: number;
    maxHeight?: number;
    label?: boolean;
  }>(),
  { zoom: 0.78, maxHeight: 300, label: true },
);

/** Rows drawn before the "more rows in the file" line; the frame shows about 15 of them. */
const MAX_ROWS = 20;
/** Body rows kept below a frozen header block, which can be most of the first rows. */
const BODY_ROWS = 15;

/**
 * Keeps only the sheet shown, cut to its first rows with the renderer's own gap marker, so a long
 * example does not put thousands of cells into the page HTML and payload. A cut sheet is a static
 * excerpt: its frozen pane is dropped, since pinned header rows would leave only a few body rows
 * visible in the small frame while scrolling.
 */
function trimSheet(sheet: PreviewSheet): {
  sheet: PreviewSheet;
  trimmed: boolean;
  headerRows: number;
} {
  const headerRows = sheet.freeze?.rows ?? 0;
  const limit = Math.max(MAX_ROWS, (sheet.freeze?.rows ?? 0) + BODY_ROWS);
  if (sheet.rows <= limit || (sheet.gap && sheet.gap.after <= limit)) {
    return { sheet, trimmed: false, headerRows };
  }
  const cells: PreviewSheet["cells"] = {};
  for (const [address, cell] of Object.entries(sheet.cells)) {
    const row = Number(/\d+$/.exec(address)?.[0]);
    if (row <= limit) cells[address] = cell;
  }
  const { freeze: _freeze, ...rest } = sheet;
  return {
    sheet: { ...rest, cells, gap: { after: limit, hidden: sheet.rows - limit } },
    trimmed: true,
    headerRows,
  };
}

const { data: model } = await useAsyncData(
  `changelog-sheet:${props.artifact}:${props.sheet ?? ""}`,
  async () => {
    const workbook = await loadWorkbookPreview(props.artifact);
    if (!workbook) return null;
    const found = props.sheet ? workbook.sheets.findIndex((s) => s.name === props.sheet) : 0;
    const index = Math.max(0, found);
    const sheet = workbook.sheets[index];
    if (!sheet) return null;
    return { index, ...trimSheet(sheet), styles: workbook.styles, dxfs: workbook.dxfs };
  },
);
const index = computed(() => model.value?.index ?? 0);
const sheet = computed(() => model.value?.sheet ?? null);
// Narrow screens: draw the sheet smaller so more of its columns fit beside the gutter.
const narrow = ref(false);
onMounted(() => {
  narrow.value = window.matchMedia("(max-width: 767px)").matches;
});
const effectiveZoom = computed(() => (narrow.value ? props.zoom * 0.8 : props.zoom));
/** Body rows the frame shows without scrolling below a frozen header block. */
const VISIBLE_BODY_ROWS = 6;
const COLUMN_HEADER_PX = 22;
/**
 * The frame grows past maxHeight for a sheet whose frozen header block (a report header and the
 * table header) would otherwise leave only two or three body rows in view.
 */
const frameHeight = computed(() => {
  const data = model.value;
  if (!data || data.headerRows === 0) return props.maxHeight;
  const rowPx = (row: number) => data.sheet.rowHeights[row] ?? data.sheet.defaultRowHeight;
  let rows = 0;
  for (let row = 1; row <= data.headerRows + VISIBLE_BODY_ROWS; row++) rows += rowPx(row);
  return Math.max(props.maxHeight, Math.ceil(COLUMN_HEADER_PX + rows * effectiveZoom.value) + 2);
});
const href = computed(() => `/playground/${props.artifact}?sheet=${index.value}`);
</script>

<template>
  <figure v-if="model && sheet" class="cl-sheet">
    <figcaption v-if="label" class="cl-sheet-label">
      <span>What Excel opens</span>
      <NuxtLink :to="href" class="cl-sheet-open"
        >{{ artifact }}.xlsx <UIcon name="i-lucide-arrow-up-right" class="size-3.5"
      /></NuxtLink>
    </figcaption>
    <div class="cl-sheet-frame" :style="{ maxHeight: `${frameHeight}px` }">
      <XlsxSheet
        :sheet="sheet"
        :styles="model.styles"
        :dxfs="model.dxfs"
        :zoom="effectiveZoom"
        :extra-rows="model.trimmed ? 0 : 1"
      />
    </div>
  </figure>
</template>

<style scoped>
.cl-sheet {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  margin: 0;
}
.cl-sheet-label {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  font-size: 11px;
  line-height: 16px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ui-text-muted);
}
.cl-sheet-open {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--font-mono);
  letter-spacing: 0;
  text-transform: none;
  color: var(--ui-text-muted);
}
.cl-sheet-open:hover {
  color: var(--ui-primary);
}
.cl-sheet-frame {
  width: fit-content;
  max-width: 100%;
  overflow: auto;
  border-radius: 6px;
  background: #fff;
  border: 1px solid var(--ui-border);
  box-shadow: 0 18px 40px -30px rgba(16, 60, 36, 0.55);
}
/* The "more rows in the file" line is centred on the whole sheet, which can be wider than the
   frame; keep its label at the left of the frame so it stays readable. */
.cl-sheet-frame :deep(.xs-gap) {
  place-items: center start;
}
.cl-sheet-frame :deep(.xs-gap span) {
  left: 56px;
}
</style>
