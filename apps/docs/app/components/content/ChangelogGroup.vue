<script setup lang="ts">
/**
 * The changes of a release of one kind, each a `changelog-change`:
 *
 * ::changelog-group{kind="new"}       the features without a headline block
 * ::changelog-group{kind="breaking"}  linked to the entry's `migration` guide
 * ::changelog-group{kind="changed"}   changed defaults or behavior in a minor release
 * ::changelog-group{kind="fixes"}
 *
 * In the feed, new changes are a two-column list, breaking changes a block of titles, and fixes
 * are counted (a patch release lists them). On the version page every change is written in full.
 */
import { computed, inject, provide } from "vue";
import ClText from "../changelog/ClText.vue";
import {
  changelogContextKey,
  changelogGroupKey,
  plural,
  type ChangelogGroupKind,
} from "../../utils/changelog";

const props = withDefaults(
  defineProps<{
    kind?: ChangelogGroupKind;
    label?: string;
    note?: string;
  }>(),
  { kind: "new" },
);

provide(changelogGroupKey, { kind: props.kind });
const context = inject(changelogContextKey, null);
const feed = computed(() => context?.mode === "feed");
const entry = computed(() => context?.entry);
const counts = computed(() => context?.counts);
const minor = computed(() => entry.value?.version.split(".").slice(0, 2).join("."));
const isPatch = computed(() => entry.value?.type === "patch");
const hasFeatures = computed(() => (counts.value?.new ?? 0) > 0);

const newLabel = computed(() => {
  if (props.label) return props.label;
  if (feed.value) return `Also new in ${minor.value}`;
  return "More new features";
});
const isBreakingLike = computed(() => props.kind === "breaking" || props.kind === "changed");
const blockTitle = computed(() =>
  props.kind === "changed"
    ? `${plural(counts.value?.changed ?? 0, "change")} of default or behavior`
    : plural(counts.value?.breaking ?? 0, "breaking change"),
);
const pageHeading = computed(() => {
  if (props.kind === "breaking") return "Breaking changes";
  if (props.kind === "changed") return "Changed defaults and behavior";
  if (props.kind === "fixes") return "Fixes";
  return props.label ?? "New";
});
</script>

<template>
  <!-- feed: patch releases list their fixes; other releases count them in the footer -->
  <div v-if="feed && kind === 'fixes' && !isPatch" hidden />

  <section v-else-if="feed && isBreakingLike" class="cl-breaking">
    <div class="cl-breaking-intro">
      <h3 class="cl-breaking-title">{{ blockTitle }}</h3>
      <p v-if="note" class="cl-breaking-note"><ClText :text="note" /></p>
      <NuxtLink v-if="kind === 'breaking' && entry?.migration" :to="entry.migration" class="cl-link"
        >Migration guide →</NuxtLink
      >
    </div>
    <ul class="cl-breaking-list">
      <slot />
    </ul>
  </section>

  <section v-else-if="feed && kind === 'fixes'" class="cl-fixes-feed">
    <ul>
      <slot />
    </ul>
  </section>

  <section v-else-if="feed" class="cl-new-feed">
    <div class="cl-eyebrow">{{ newLabel }}</div>
    <div class="cl-new-grid">
      <slot />
    </div>
  </section>

  <!-- version page -->
  <section v-else class="cl-group" :class="`is-${kind}`">
    <h2 v-if="!(kind === 'new' && hasFeatures && !label)" class="cl-group-title">
      {{ pageHeading }}
    </h2>
    <h2 v-else class="cl-group-title is-sub">{{ newLabel }}</h2>
    <div v-if="isBreakingLike && (note || entry?.migration)" class="cl-group-note">
      <ClText v-if="note" :text="note" />
      <NuxtLink v-if="kind === 'breaking' && entry?.migration" :to="entry.migration" class="cl-link"
        >Migration guide →</NuxtLink
      >
    </div>
    <div class="cl-group-list">
      <slot />
    </div>
  </section>
</template>

<style scoped>
.cl-eyebrow {
  margin-bottom: 18px;
  font-size: 12px;
  line-height: 16px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--ui-text-muted);
}
.cl-new-feed {
  margin-top: 8px;
}
.cl-new-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  column-gap: 40px;
  row-gap: 22px;
}

/* breaking changes: one block, amber edge, titles on the right */
.cl-breaking {
  display: grid;
  grid-template-columns: minmax(0, 260px) minmax(0, 1fr);
  gap: 32px;
  padding: 26px 30px;
  border: 1px solid var(--ui-border);
  border-left: 3px solid var(--cl-amber);
  border-radius: 12px;
  background: var(--ui-bg-elevated);
}
.cl-breaking-intro {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.cl-breaking-title {
  margin: 0;
  font-size: 20px;
  line-height: 26px;
  font-weight: 700;
  color: var(--ui-text-highlighted);
}
.cl-breaking-note {
  margin: 0;
  font-size: 14px;
  line-height: 22px;
  color: var(--ui-text-toned);
}
.cl-breaking-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.cl-fixes-feed ul {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
}

/* version page */
.cl-group {
  margin: 0;
}
.cl-group-title {
  margin: 0 0 22px;
  padding-top: 28px;
  border-top: 1px solid var(--ui-border);
  font-size: 28px;
  line-height: 34px;
  font-weight: 760;
  letter-spacing: -0.022em;
  color: var(--ui-text-highlighted);
}
.cl-group-title.is-sub {
  font-size: 22px;
  line-height: 28px;
}
.cl-group-note {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px 14px;
  max-width: 720px;
  margin: -8px 0 24px;
  font-size: 15px;
  line-height: 24px;
  color: var(--ui-text-toned);
}
.cl-group-list {
  display: flex;
  flex-direction: column;
  gap: 30px;
}

@media (max-width: 767px) {
  .cl-new-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .cl-breaking {
    grid-template-columns: minmax(0, 1fr);
    gap: 18px;
    padding: 20px;
  }
}
</style>
