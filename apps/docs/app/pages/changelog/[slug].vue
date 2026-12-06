<script setup lang="ts">
import { computed } from "vue";
import ChangelogEntry from "../../components/changelog/ChangelogEntry.vue";
import { compareVersionsDesc, formatShortDate, isPublished } from "../../utils/changelog";

const route = useRoute();
const path = computed(() => `/changelog/${String(route.params.slug)}`);

const { data: entries } = await useAsyncData("changelog:versions", () =>
  queryCollection("changelog").select("version", "date", "type", "path").all(),
);
const { data: page } = await useAsyncData(
  () => `changelog:${path.value}`,
  () => queryCollection("changelog").path(path.value).first(),
  { watch: [path] },
);
if (!page.value || !isPublished(page.value.version)) {
  throw createError({ statusCode: 404, statusMessage: "Release not found", fatal: true });
}

const sorted = computed(() =>
  (entries.value ?? [])
    .filter((e) => isPublished(e.version))
    .sort((a, b) => compareVersionsDesc(a.version, b.version)),
);
const index = computed(() => sorted.value.findIndex((e) => e.path === path.value));
const newer = computed(() => (index.value > 0 ? sorted.value[index.value - 1] : undefined));
const older = computed(() => sorted.value[index.value + 1]);

useSeo({
  title: computed(() => `typed-xlsx ${page.value?.version} release notes`),
  description: computed(() => page.value?.summary ?? ""),
  type: "article",
});
</script>

<template>
  <UContainer v-if="page" class="cl-version docs-shell">
    <NuxtLink to="/changelog" class="cl-back"
      ><UIcon name="i-lucide-arrow-left" class="size-4" /> All releases</NuxtLink
    >

    <ChangelogEntry :page="page" mode="page" />

    <nav class="cl-surround" aria-label="Other releases">
      <NuxtLink v-if="older" :to="older.path" class="cl-surround-link">
        <span class="cl-surround-label">Older</span>
        <span class="cl-surround-version">{{ older.version }}</span>
        <span class="cl-surround-date">{{ formatShortDate(older.date) }}</span>
      </NuxtLink>
      <NuxtLink v-else to="/changelog/earlier" class="cl-surround-link">
        <span class="cl-surround-label">Older</span>
        <span class="cl-surround-version">Earlier releases</span>
      </NuxtLink>
      <NuxtLink v-if="newer" :to="newer.path" class="cl-surround-link is-next">
        <span class="cl-surround-label">Newer</span>
        <span class="cl-surround-version">{{ newer.version }}</span>
        <span class="cl-surround-date">{{ formatShortDate(newer.date) }}</span>
      </NuxtLink>
    </nav>
  </UContainer>
</template>

<style scoped>
.cl-version {
  max-width: 1080px;
  padding-top: 40px;
  padding-bottom: 120px;
}
.cl-back {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 36px;
  font-size: 14px;
  color: var(--ui-text-muted);
}
.cl-back:hover {
  color: var(--ui-primary);
}
.cl-surround {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
  margin-top: 64px;
}
.cl-surround-link {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 18px 20px;
  border: 1px solid var(--ui-border);
  border-radius: 10px;
  background: var(--ui-bg-elevated);
}
.cl-surround-link:hover {
  border-color: var(--ui-border-accented);
}
.cl-surround-link.is-next {
  grid-column: 2;
  align-items: flex-end;
  text-align: right;
}
.cl-surround-label {
  font-size: 12px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--ui-text-muted);
}
.cl-surround-version {
  font-family: var(--font-mono);
  font-size: 18px;
  font-weight: 700;
  color: var(--ui-text-highlighted);
}
.cl-surround-date {
  font-size: 13px;
  color: var(--ui-text-muted);
}
@media (max-width: 767px) {
  .cl-version {
    padding-top: 24px;
  }
  .cl-back {
    margin-bottom: 20px;
  }
}
</style>
