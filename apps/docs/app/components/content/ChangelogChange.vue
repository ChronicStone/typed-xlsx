<script setup lang="ts">
/**
 * One change of a release, inside a `changelog-group`.
 *
 * :::changelog-change{title="Icon sets" summary="One sentence for the feed." snippet='iconSet: { icons: "3-arrows" }' docs="/styling/data-bars-and-color-scales"}
 * The change in full, for the version page: what it does, its limits, and code when it helps.
 * :::
 *
 * `artifact` and `sheet` draw a real workbook under the text on the version page.
 */
import { computed, inject } from "vue";
import ClText from "../changelog/ClText.vue";
import ChangelogSheet from "../changelog/ChangelogSheet.vue";
import { changelogContextKey, changelogGroupKey } from "../../utils/changelog";

const props = defineProps<{
  title?: string;
  summary?: string;
  snippet?: string;
  docs?: string;
  artifact?: string;
  sheet?: string;
  zoom?: number | string;
}>();

const context = inject(changelogContextKey, null);
const group = inject(changelogGroupKey, { kind: "new" as const });
const feed = computed(() => context?.mode === "feed");
const id = computed(() =>
  (props.title ?? props.summary ?? "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60),
);
</script>

<template>
  <!-- feed, breaking block: the title only -->
  <li
    v-if="feed && (group.kind === 'breaking' || group.kind === 'changed')"
    class="cl-breaking-item"
  >
    <ClText :text="title ?? summary" />
  </li>

  <!-- feed, patch release: one plain sentence per fix -->
  <li v-else-if="feed && group.kind === 'fixes'" class="cl-fix-item">
    <ClText :text="summary ?? title" />
  </li>

  <!-- feed, compact list -->
  <div v-else-if="feed" class="cl-compact">
    <div class="cl-compact-title"><ClText :text="title" /></div>
    <p v-if="summary" class="cl-compact-summary"><ClText :text="summary" /></p>
    <code v-if="snippet" class="cl-compact-snippet">{{ snippet }}</code>
  </div>

  <!-- version page: the change in full -->
  <article v-else :id="id" class="cl-change" :class="`is-${group.kind}`">
    <div v-if="title" class="cl-change-head">
      <h3 class="cl-change-title"><ClText :text="title" /></h3>
      <NuxtLink v-if="docs" :to="docs" class="cl-link">{{
        group.kind === "breaking" ? "How to upgrade →" : "Docs →"
      }}</NuxtLink>
    </div>
    <div class="cl-change-body">
      <slot>
        <p><ClText :text="summary" /></p>
      </slot>
    </div>
    <code v-if="snippet && !$slots.default" class="cl-compact-snippet">{{ snippet }}</code>
    <ChangelogSheet
      v-if="artifact"
      class="cl-change-sheet"
      :artifact="artifact"
      :sheet="sheet"
      :zoom="Number(zoom) || 0.78"
      :max-height="340"
    />
  </article>
</template>

<style scoped>
.cl-breaking-item {
  font-size: 14px;
  line-height: 22px;
  color: var(--ui-text);
}
.cl-fix-item {
  font-size: 15px;
  line-height: 24px;
  color: var(--ui-text);
}

.cl-compact {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.cl-compact-title {
  font-size: 16px;
  line-height: 22px;
  font-weight: 650;
  color: var(--ui-text-highlighted);
}
.cl-compact-summary {
  margin: 0;
  font-size: 14px;
  line-height: 21px;
  color: var(--ui-text-toned);
}
.cl-compact-snippet {
  display: block;
  margin-top: 2px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--font-mono);
  font-size: 12.5px;
  line-height: 18px;
  color: var(--ui-text);
  background: none !important;
  padding: 0 !important;
}

.cl-change {
  min-width: 0;
}
.cl-change-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 8px;
}
.cl-change-title {
  margin: 0;
  font-size: 18px;
  line-height: 26px;
  font-weight: 700;
  color: var(--ui-text-highlighted);
}
.cl-change-body {
  max-width: 760px;
  font-size: 15.5px;
  line-height: 26px;
  color: var(--ui-text-toned);
}
.cl-change-body :deep(p) {
  margin: 0 0 12px;
}
.cl-change-body :deep(p:last-child) {
  margin-bottom: 0;
}
.cl-change-body :deep(ul) {
  margin: 0 0 12px;
  padding-left: 1.2em;
  list-style: disc;
}
.cl-change-body :deep(li) {
  margin: 4px 0;
}
.cl-change-body :deep(pre) {
  margin: 14px 0 !important;
}
.cl-change-sheet {
  margin-top: 16px;
  max-width: 640px;
}
</style>
