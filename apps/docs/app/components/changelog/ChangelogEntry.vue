<script setup lang="ts">
/**
 * One release: its header, then its content/changelog/<version>.md body. The body's changelog-*
 * components read the mode from here: `feed` on /changelog, `page` on the version page.
 */
import { computed, provide } from "vue";
import ClText from "./ClText.vue";
import {
  changelogContextKey,
  countChanges,
  formatLongDate,
  formatMediumDate,
  plural,
  type ChangelogEntryMeta,
} from "../../utils/changelog";

const props = defineProps<{
  page: ChangelogEntryMeta & { path: string; body: unknown };
  mode: "feed" | "page";
}>();

const counts = computed(() => countChanges(props.page.body));
provide(changelogContextKey, {
  get mode() {
    return props.mode;
  },
  get entry() {
    return props.page;
  },
  get counts() {
    return counts.value;
  },
  get path() {
    return props.page.path;
  },
});

const isPatch = computed(() => props.page.type === "patch");
const countLine = computed(() =>
  [
    counts.value.new && `${counts.value.new} new`,
    counts.value.breaking && `${counts.value.breaking} breaking`,
    counts.value.changed && `${counts.value.changed} changed`,
    counts.value.fixes && plural(counts.value.fixes, "fix", "fixes"),
  ]
    .filter(Boolean)
    .join(" · "),
);
const feedFixesShown = 3;
const moreFixes = computed(() => Math.max(0, counts.value.fixes - feedFixesShown));
</script>

<template>
  <!-- patch release in the feed: a compact row -->
  <article
    v-if="mode === 'feed' && isPatch"
    :id="`v${page.version}`"
    class="cl-entry cl-entry-patch"
    :data-version="page.version"
    :class="{ 'is-trimmed': moreFixes > 0 }"
  >
    <div class="cl-patch-side">
      <NuxtLink :to="page.path" class="cl-patch-version">{{ page.version }}</NuxtLink>
      <div class="cl-patch-meta">Patch · {{ formatMediumDate(page.date) }}</div>
    </div>
    <div class="cl-patch-body">
      <ContentRenderer :value="page" />
      <NuxtLink v-if="moreFixes" :to="page.path" class="cl-link cl-patch-more">
        {{ plural(moreFixes, "more fix", "more fixes") }} →
      </NuxtLink>
    </div>
  </article>

  <article
    v-else
    :id="mode === 'feed' ? `v${page.version}` : undefined"
    class="cl-entry"
    :class="`is-${mode}`"
    :data-version="page.version"
  >
    <header class="cl-entry-head">
      <div class="cl-entry-id">
        <div class="cl-entry-tagline">
          <span class="cl-tag" :class="`is-${page.type}`">{{ page.type.toUpperCase() }}</span>
          <time :datetime="page.date">{{ formatLongDate(page.date) }}</time>
        </div>
        <component :is="mode === 'feed' ? 'h2' : 'h1'" class="cl-entry-version">
          <NuxtLink v-if="mode === 'feed'" :to="page.path">{{ page.version }}</NuxtLink>
          <template v-else>{{ page.version }}</template>
        </component>
        <p class="cl-entry-summary"><ClText :text="page.summary" /></p>
      </div>
      <div class="cl-entry-aside">
        <code v-if="page.install" class="cl-install">{{ page.install }}</code>
        <div class="cl-counts">{{ countLine }}</div>
      </div>
    </header>

    <div class="cl-entry-body">
      <ContentRenderer :value="page" />
    </div>

    <footer v-if="mode === 'feed'" class="cl-entry-foot">
      <span
        >{{ counts.fixes ? `${plural(counts.fixes, "fix", "fixes")} and every` : "Every" }} detail
        on the {{ page.version }} page</span
      >
      <NuxtLink :to="page.path" class="cl-link"
        >All {{ plural(counts.total, "change") }} →</NuxtLink
      >
    </footer>
  </article>
</template>

<style scoped>
.cl-entry {
  display: flex;
  flex-direction: column;
  gap: 40px;
  padding: 48px 0 64px;
  border-top: 1px solid var(--ui-border);
  scroll-margin-top: calc(var(--ui-header-height) + 16px);
}
.cl-entry.is-page {
  padding-top: 0;
  border-top: 0;
}
.cl-entry-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 32px;
}
.cl-entry-id {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}
.cl-entry-tagline {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 13px;
  line-height: 16px;
  color: var(--ui-text-muted);
}
.cl-tag {
  padding: 2px 8px;
  border-radius: 4px;
  font-family: var(--font-mono);
  font-weight: 600;
  font-size: 13px;
  line-height: 16px;
}
.cl-tag.is-major {
  background: var(--ui-primary);
  color: var(--ui-text-inverted);
}
.cl-tag.is-minor {
  border: 1px solid var(--ui-primary);
  padding: 1px 7px;
  color: var(--ui-primary);
}
.cl-tag.is-patch {
  border: 1px solid var(--ui-border-accented);
  padding: 1px 7px;
  color: var(--ui-text-muted);
}
.cl-entry-version {
  margin: 0;
  font-family: var(--font-mono);
  font-weight: 700;
  font-size: 72px;
  line-height: 76px;
  letter-spacing: -0.04em;
  color: var(--ui-text-highlighted);
}
.cl-entry-version a:hover {
  color: var(--ui-primary);
}
.cl-entry-summary {
  max-width: 620px;
  margin: 0;
  font-size: 20px;
  line-height: 30px;
  color: var(--ui-text);
  text-wrap: pretty;
}
.cl-entry-aside {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  flex-shrink: 0;
  gap: 8px;
}
.cl-install {
  padding: 8px 12px;
  border-radius: 6px;
  background: var(--ui-bg-elevated);
  border: 1px solid var(--ui-border-muted);
  font-family: var(--font-mono);
  font-size: 14px;
  line-height: 18px;
  color: var(--ui-text-toned);
}
.cl-counts {
  font-size: 14px;
  line-height: 18px;
  color: var(--ui-text-muted);
}
.cl-entry-body {
  display: flex;
  flex-direction: column;
  gap: 40px;
  min-width: 0;
}
/* ContentRenderer wraps the body in one element: space its blocks evenly */
.cl-entry-body > :deep(*) {
  display: flex;
  flex-direction: column;
  gap: 48px;
  min-width: 0;
}
.cl-entry-body > :deep(*) > * {
  margin: 0;
}
.cl-entry.is-page .cl-entry-body > :deep(*) {
  gap: 56px;
}
.cl-entry-foot {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 16px;
  margin-top: -8px;
  font-size: 14px;
  line-height: 20px;
  color: var(--ui-text-muted);
}

/* patch row */
.cl-entry-patch {
  display: grid;
  grid-template-columns: 200px minmax(0, 1fr);
  gap: 24px;
  padding: 36px 0 44px;
}
.cl-patch-version {
  font-family: var(--font-mono);
  font-weight: 700;
  font-size: 32px;
  line-height: 38px;
  letter-spacing: -0.02em;
  color: var(--ui-text-highlighted);
}
.cl-patch-version:hover {
  color: var(--ui-primary);
}
.cl-patch-meta {
  margin-top: 4px;
  font-size: 13px;
  line-height: 18px;
  color: var(--ui-text-muted);
}
.cl-patch-body > :deep(div:first-child) > * {
  margin: 0;
}
.cl-patch-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
  padding-top: 6px;
}
.cl-entry-patch.is-trimmed .cl-patch-body :deep(.cl-fixes-feed li:nth-child(n + 4)) {
  display: none;
}

@media (max-width: 767px) {
  .cl-entry {
    gap: 28px;
    padding: 32px 0 40px;
  }
  .cl-entry-head {
    flex-direction: column;
    align-items: flex-start;
    gap: 16px;
  }
  .cl-entry-aside {
    align-items: flex-start;
  }
  .cl-entry-version {
    font-size: 56px;
    line-height: 60px;
  }
  .cl-entry-summary {
    font-size: 18px;
    line-height: 28px;
  }
  .cl-entry-foot {
    flex-direction: column;
    gap: 6px;
  }
  .cl-entry-patch {
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
    padding: 28px 0 32px;
  }
  .cl-patch-side {
    display: flex;
    align-items: baseline;
    gap: 12px;
  }
  .cl-patch-version {
    font-size: 28px;
  }
  .cl-patch-meta {
    margin: 0;
  }
}
</style>
