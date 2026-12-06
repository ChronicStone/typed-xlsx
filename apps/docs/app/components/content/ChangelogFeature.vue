<script setup lang="ts">
/**
 * A headline feature of a release: the code next to the sheet it writes.
 *
 * ::changelog-feature{title="Sheet blocks" summary="One sentence for the feed." docs="/reports/sheet-blocks" artifact="changelog-sheet-blocks"}
 * Longer text, shown on the version page.
 *
 * #code
 * ```ts twoslash [report.ts]
 * …
 * ```
 * ::
 *
 * Without `artifact`, an `#output` slot shows what the code prints instead of a sheet.
 * `flip` puts the sheet on the left with the text and code beside it.
 */
import { computed, inject, ref, useSlots } from "vue";
import ClText from "../changelog/ClText.vue";
import ChangelogSheet from "../changelog/ChangelogSheet.vue";
import { changelogContextKey } from "../../utils/changelog";

const props = withDefaults(
  defineProps<{
    title: string;
    summary?: string;
    docs?: string;
    artifact?: string;
    sheet?: string;
    zoom?: number | string;
    flip?: boolean | string;
    lines?: number | string;
  }>(),
  { zoom: 0.78 },
);

const slots = useSlots();
const context = inject(changelogContextKey, null);
const feed = computed(() => context?.mode === "feed");
const flipped = computed(() => props.flip === true || props.flip === "" || props.flip === "true");
const zoom = computed(() => Number(props.zoom) || 0.78);
const open = ref(false);
const id = computed(() =>
  props.title
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, ""),
);
</script>

<template>
  <section :id="feed ? undefined : id" class="cl-feature" :class="{ 'is-flipped': flipped }">
    <div class="cl-feature-head">
      <h3 class="cl-feature-title"><ClText :text="title" /></h3>
      <NuxtLink v-if="docs" :to="docs" class="cl-link">Docs →</NuxtLink>
    </div>

    <div v-if="!feed || !summary" class="cl-feature-prose">
      <slot />
    </div>
    <p v-else class="cl-feature-summary"><ClText :text="summary" /></p>

    <div class="cl-feature-body" :class="{ 'has-output': artifact || slots.output }">
      <div class="cl-feature-code" :class="{ 'is-open': open }">
        <slot name="code" />
      </div>
      <div v-if="artifact" class="cl-feature-sheet">
        <ChangelogSheet :artifact="artifact" :sheet="sheet" :zoom="zoom" />
      </div>
      <div v-else-if="slots.output" class="cl-feature-output">
        <div class="cl-feature-output-label">What it prints</div>
        <slot name="output" />
      </div>
    </div>

    <button
      v-if="slots.code"
      type="button"
      class="cl-code-toggle"
      :aria-expanded="open"
      @click="open = !open"
    >
      <span>{{ open ? "Hide code" : "Show code" }}</span>
      <span class="cl-code-toggle-meta"
        >{{ lines ? `${lines} lines` : "" }}
        <UIcon
          name="i-lucide-chevron-down"
          class="size-4 transition-transform"
          :class="{ 'rotate-180': open }"
      /></span>
    </button>
  </section>
</template>

<style scoped>
.cl-feature {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}
.cl-feature-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 16px;
}
.cl-feature-title {
  margin: 0;
  font-size: 26px;
  line-height: 32px;
  font-weight: 760;
  letter-spacing: -0.02em;
  color: var(--ui-text-highlighted);
}
.cl-feature-summary,
.cl-feature-prose {
  max-width: 700px;
  margin: 0;
  font-size: 16px;
  line-height: 26px;
  color: var(--ui-text-toned);
}
.cl-feature-prose :deep(p) {
  margin: 0 0 12px;
}
.cl-feature-prose :deep(p:last-child) {
  margin-bottom: 0;
}
.cl-feature-prose :deep(ul) {
  margin: 0 0 12px;
  padding-left: 1.2em;
  list-style: disc;
}

/* code beside the sheet, in one dark-green card */
.cl-feature-body {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  margin-top: 4px;
  border: 1px solid var(--doc-code-line);
  border-radius: 12px;
  overflow: hidden;
  background: var(--doc-code-bg);
  box-shadow: var(--doc-code-shadow);
}
.cl-feature-body.has-output {
  grid-template-columns: minmax(0, 470px) minmax(0, 1fr);
}
.cl-feature-code {
  min-width: 0;
}
.cl-feature-code :deep(pre),
.cl-feature-code :deep(.shiki) {
  margin: 0 !important;
  border: 0 !important;
  border-radius: 0 !important;
  box-shadow: none !important;
  font-size: 12.5px !important;
  line-height: 21px !important;
}
.cl-feature-code :deep(> div),
.cl-feature-code :deep(> div > div) {
  margin: 0 !important;
  border: 0 !important;
  border-radius: 0 !important;
}
.cl-feature-sheet,
.cl-feature-output {
  min-width: 0;
  padding: 20px;
  border-left: 1px solid var(--doc-code-line);
  background: color-mix(in oklab, var(--doc-code-bg) 88%, #3ee38c 4%);
}
.cl-feature-output-label {
  margin-bottom: 10px;
  font-size: 11px;
  line-height: 16px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--doc-code-dim);
}
.cl-feature-output :deep(pre) {
  margin: 0 !important;
  box-shadow: none !important;
  white-space: pre-wrap !important;
}
.cl-feature-sheet :deep(.cl-sheet-label),
.cl-feature-sheet :deep(.cl-sheet-open) {
  color: var(--doc-code-dim);
}
.cl-feature-sheet :deep(.cl-sheet-open:hover) {
  color: #5ee8a0;
}
.cl-feature-sheet :deep(.cl-sheet-frame) {
  border-color: transparent;
}

/* flipped: the sheet on the left, the text and code on the right */
@media (min-width: 1024px) {
  .cl-feature.is-flipped {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    grid-template-areas:
      "sheet head"
      "sheet prose"
      "sheet code";
    grid-template-rows: auto auto 1fr;
    column-gap: 40px;
    row-gap: 14px;
    align-items: start;
  }
  .cl-feature.is-flipped .cl-feature-head {
    grid-area: head;
  }
  .cl-feature.is-flipped .cl-feature-prose,
  .cl-feature.is-flipped .cl-feature-summary {
    grid-area: prose;
  }
  .cl-feature.is-flipped .cl-feature-body {
    display: contents;
  }
  .cl-feature.is-flipped .cl-feature-code {
    grid-area: code;
    border: 1px solid var(--doc-code-line);
    border-radius: 10px;
    overflow: hidden;
    background: var(--doc-code-bg);
  }
  .cl-feature.is-flipped .cl-feature-sheet {
    grid-area: sheet;
    align-self: center;
    padding: 0;
    border: 0;
    background: none;
  }
  .cl-feature.is-flipped .cl-feature-sheet :deep(.cl-sheet-label),
  .cl-feature.is-flipped .cl-feature-sheet :deep(.cl-sheet-open) {
    color: var(--ui-text-muted);
  }
  .cl-feature.is-flipped .cl-feature-sheet :deep(.cl-sheet-frame) {
    border-color: var(--ui-border);
  }
}

.cl-code-toggle {
  display: none;
}

/* narrow screens: the sheet first, the code behind "Show code" */
@media (max-width: 767px) {
  .cl-feature-title {
    font-size: 22px;
    line-height: 28px;
  }
  .cl-feature-body,
  .cl-feature-body.has-output {
    display: flex;
    flex-direction: column-reverse;
    border: 0;
    border-radius: 0;
    background: none;
    box-shadow: none;
    overflow: visible;
  }
  .cl-feature-sheet,
  .cl-feature-output {
    padding: 0;
    border: 0;
    background: none;
  }
  .cl-feature-output {
    padding: 14px;
    border-radius: 10px;
    background: var(--doc-code-bg);
  }
  .cl-feature-sheet :deep(.cl-sheet-label),
  .cl-feature-sheet :deep(.cl-sheet-open) {
    color: var(--ui-text-muted);
  }
  .cl-feature-sheet :deep(.cl-sheet-frame) {
    border-color: var(--ui-border);
  }
  .cl-feature-code {
    display: none;
    margin-top: 10px;
    border: 1px solid var(--doc-code-line);
    border-radius: 10px;
    overflow: hidden;
    background: var(--doc-code-bg);
  }
  .cl-feature-code.is-open {
    display: block;
  }
  .cl-code-toggle {
    order: 10;
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    padding: 12px 16px;
    border: 1px solid var(--ui-border);
    border-radius: 10px;
    background: var(--ui-bg-elevated);
    font-family: var(--font-mono);
    font-size: 14px;
    color: var(--ui-text-highlighted);
  }
  .cl-code-toggle-meta {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-family: var(--font-sans);
    color: var(--ui-text-muted);
  }
  .cl-feature-body {
    order: 5;
  }
}
</style>
