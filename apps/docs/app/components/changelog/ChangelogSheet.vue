<script setup lang="ts">
/**
 * A sheet of a real generated example workbook, drawn like the playground, for the changelog.
 * The workbook comes from packages/examples/showcase/<artifact>, built from the code beside it.
 */
import { computed, onMounted, ref } from "vue";
import XlsxSheet from "../playground/XlsxSheet.vue";
import { loadWorkbookPreview } from "../playground/xlsx";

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

const { data: model } = await useAsyncData(`workbook-preview:${props.artifact}`, () =>
  loadWorkbookPreview(props.artifact),
);
const index = computed(() => {
  const sheets = model.value?.sheets ?? [];
  const i = props.sheet ? sheets.findIndex((s) => s.name === props.sheet) : 0;
  return Math.max(0, i);
});
const sheet = computed(() => model.value?.sheets[index.value] ?? null);
// Narrow screens: draw the sheet smaller so more of its columns fit beside the gutter.
const narrow = ref(false);
onMounted(() => {
  narrow.value = window.matchMedia("(max-width: 767px)").matches;
});
const effectiveZoom = computed(() => (narrow.value ? props.zoom * 0.8 : props.zoom));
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
    <div class="cl-sheet-frame" :style="{ maxHeight: `${maxHeight}px` }">
      <XlsxSheet
        :sheet="sheet"
        :styles="model.styles"
        :dxfs="model.dxfs"
        :zoom="effectiveZoom"
        :extra-rows="1"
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
</style>
