<script setup lang="ts">
/**
 * Notes about a release that are not a change, such as bundle sizes. Version page only.
 *
 * ::changelog-notes{title="Bundle size"}
 * …
 * ::
 */
import { computed, inject } from "vue";
import { changelogContextKey } from "../../utils/changelog";

defineProps<{ title?: string }>();
const context = inject(changelogContextKey, null);
const feed = computed(() => context?.mode === "feed");
</script>

<template>
  <section v-if="!feed" class="cl-notes">
    <h2 v-if="title" class="cl-notes-title">{{ title }}</h2>
    <div class="cl-notes-body"><slot /></div>
  </section>
</template>

<style scoped>
.cl-notes {
  margin: 0;
}
.cl-notes-title {
  margin: 0 0 16px;
  padding-top: 28px;
  border-top: 1px solid var(--ui-border);
  font-size: 22px;
  line-height: 28px;
  font-weight: 760;
  color: var(--ui-text-highlighted);
}
.cl-notes-body {
  max-width: 760px;
  font-size: 15.5px;
  line-height: 26px;
  color: var(--ui-text-toned);
}
.cl-notes-body :deep(p) {
  margin: 0 0 12px;
}
</style>
