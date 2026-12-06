<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import ChangelogEntry from "../../components/changelog/ChangelogEntry.vue";
import {
  compareVersionsDesc,
  isPublished,
  EARLIER_RELEASES,
  formatShortDate,
} from "../../utils/changelog";

useSeo({
  title: "Changelog",
  description:
    "Every typed-xlsx release with code you can copy and the sheet it writes. Breaking changes link to the migration guide.",
  type: "website",
});

const { data: entries } = await useAsyncData("changelog:feed", () =>
  queryCollection("changelog").all(),
);
const sorted = computed(() =>
  (entries.value ?? [])
    .filter((e) => isPublished(e.version))
    .sort((a, b) => compareVersionsDesc(a.version, b.version)),
);

/* ---------- the version under the reading line, for the rail and the mobile menu ---------- */
const active = ref<string | undefined>(undefined);
const activeVersion = computed(() => active.value ?? sorted.value[0]?.version);
const activeEntry = computed(() => sorted.value.find((e) => e.version === activeVersion.value));
let observer: IntersectionObserver | undefined;
onMounted(() => {
  const visible = new Map<string, number>();
  observer = new IntersectionObserver(
    (records) => {
      for (const r of records) {
        const v = (r.target as HTMLElement).dataset.version!;
        if (r.isIntersecting) visible.set(v, r.boundingClientRect.top);
        else visible.delete(v);
      }
      const first = sorted.value.find((e) => visible.has(e.version));
      if (first) active.value = first.version;
    },
    { rootMargin: "-120px 0px -55% 0px" },
  );
  for (const el of document.querySelectorAll<HTMLElement>(".cl-feed [data-version]"))
    observer.observe(el);
});
onBeforeUnmount(() => observer?.disconnect());

function jump(event: Event) {
  const version = (event.target as HTMLSelectElement).value;
  if (version === "earlier") return navigateTo("/changelog/earlier");
  active.value = version;
  document.getElementById(`v${version}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  history.replaceState(null, "", `#v${version}`);
}
</script>

<template>
  <UContainer class="cl-page docs-shell">
    <!-- narrow screens: a sticky "Jump to" menu under the header -->
    <div class="cl-jump">
      <span class="cl-jump-label">Jump to</span>
      <span class="cl-jump-value"
        >{{ activeEntry?.version }} ·
        {{ activeEntry ? formatShortDate(activeEntry.date) : "" }}
        <UIcon name="i-lucide-chevron-down" class="size-4"
      /></span>
      <select
        class="cl-jump-select"
        :value="activeVersion"
        aria-label="Jump to a version"
        @change="jump"
      >
        <option v-for="e in sorted" :key="e.version" :value="e.version">
          {{ e.version }} · {{ formatShortDate(e.date) }}
        </option>
        <option value="earlier">
          Earlier releases ({{ EARLIER_RELEASES.from }} back to {{ EARLIER_RELEASES.to }})
        </option>
      </select>
    </div>

    <div class="cl-layout">
      <nav class="cl-rail" aria-label="Versions">
        <div class="cl-rail-title">Versions</div>
        <a
          v-for="e in sorted"
          :key="e.version"
          :href="`#v${e.version}`"
          class="cl-rail-item"
          :class="{ 'is-active': e.version === activeVersion, [`is-${e.type}`]: true }"
          :aria-current="e.version === activeVersion ? 'true' : undefined"
        >
          <span class="cl-rail-dot" />
          <span class="cl-rail-version">{{ e.version }}</span>
          <span class="cl-rail-date">{{ formatShortDate(e.date) }}</span>
        </a>
        <NuxtLink to="/changelog/earlier" class="cl-rail-earlier"
          >Earlier releases<br />{{ EARLIER_RELEASES.from }} → {{ EARLIER_RELEASES.to }}</NuxtLink
        >
      </nav>

      <div class="cl-feed">
        <header class="cl-hero">
          <div class="cl-hero-eyebrow">Changelog</div>
          <h1 class="cl-hero-title">What changed, release by release</h1>
          <p class="cl-hero-lede">
            Every version of typed-xlsx with code you can copy and the sheet it writes. Breaking
            changes link to the migration guide.
          </p>
        </header>

        <ChangelogEntry v-for="e in sorted" :key="e.version" :page="e" mode="feed" />

        <NuxtLink to="/changelog/earlier" class="cl-earlier">
          <span>
            <span class="cl-earlier-title">Earlier releases</span>
            <span class="cl-earlier-sub"
              >{{ EARLIER_RELEASES.from }} back to {{ EARLIER_RELEASES.changelogTo }} as the package
              changelog wrote them, and where to find the notes back to
              {{ EARLIER_RELEASES.to }}.</span
            >
          </span>
          <span class="cl-link">Raw changelog →</span>
        </NuxtLink>
      </div>
    </div>
  </UContainer>
</template>

<style scoped>
.cl-page {
  padding-bottom: 120px;
}
.cl-layout {
  display: grid;
  grid-template-columns: 180px minmax(0, 1fr);
  gap: 72px;
  padding-top: 72px;
}

/* version rail */
.cl-rail {
  position: sticky;
  top: calc(var(--ui-header-height) + 32px);
  align-self: start;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-top: 8px;
}
.cl-rail-title {
  padding-bottom: 14px;
  font-size: 12px;
  line-height: 16px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--ui-text-muted);
}
.cl-rail-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 0;
  font-size: 13px;
  line-height: 16px;
}
.cl-rail-dot {
  width: 8px;
  height: 8px;
  flex-shrink: 0;
  border-radius: 99px;
  border: 1px solid var(--ui-text-dimmed);
}
.cl-rail-version {
  font-family: var(--font-mono);
  color: var(--ui-text-toned);
}
.cl-rail-date {
  color: var(--ui-text-dimmed);
}
.cl-rail-item:hover .cl-rail-version {
  color: var(--ui-text-highlighted);
}
.cl-rail-item.is-active .cl-rail-dot {
  border-color: var(--ui-primary);
  background: var(--ui-primary);
}
.cl-rail-item.is-active .cl-rail-version {
  font-weight: 600;
  color: var(--ui-primary);
}
.cl-rail-item.is-active .cl-rail-date {
  color: var(--ui-text-muted);
}
.cl-rail-earlier {
  padding-top: 18px;
  font-size: 13px;
  line-height: 20px;
  color: var(--ui-text-muted);
}
.cl-rail-earlier:hover {
  color: var(--ui-primary);
}

/* hero */
.cl-hero {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding-bottom: 64px;
}
.cl-hero-eyebrow {
  font-size: 14px;
  line-height: 18px;
  font-weight: 600;
  color: var(--ui-primary);
}
.cl-hero-title {
  margin: 0;
  font-size: 56px;
  line-height: 58px;
  font-weight: 800;
  letter-spacing: -0.035em;
  color: var(--ui-text-highlighted);
  text-wrap: balance;
}
.cl-hero-lede {
  max-width: 640px;
  margin: 0;
  font-size: 18px;
  line-height: 28px;
  color: var(--ui-text-toned);
}

/* earlier releases */
.cl-earlier {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  margin-top: 24px;
  padding: 28px;
  border: 1px solid var(--ui-border);
  border-radius: 12px;
  background: var(--ui-bg-elevated);
}
.cl-earlier:hover {
  border-color: var(--ui-border-accented);
}
.cl-earlier-title {
  display: block;
  font-size: 17px;
  line-height: 24px;
  font-weight: 700;
  color: var(--ui-text-highlighted);
}
.cl-earlier-sub {
  display: block;
  font-size: 14px;
  line-height: 22px;
  color: var(--ui-text-toned);
}

/* mobile jump menu */
.cl-jump {
  display: none;
}

@media (max-width: 1023px) {
  .cl-layout {
    grid-template-columns: minmax(0, 1fr);
    gap: 0;
    padding-top: 32px;
  }
  .cl-rail {
    display: none;
  }
  .cl-jump {
    position: sticky;
    top: var(--ui-header-height);
    z-index: 10;
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin: 0 calc(var(--ui-container-padding, 1rem) * -1);
    margin-inline: -1rem;
    padding: 12px 1rem;
    border-bottom: 1px solid var(--ui-border);
    background: color-mix(in oklab, var(--ui-bg) 92%, transparent);
    backdrop-filter: blur(8px);
  }
  .cl-jump-label {
    font-size: 15px;
    color: var(--ui-text-muted);
  }
  .cl-jump-value {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-family: var(--font-mono);
    font-size: 15px;
    color: var(--ui-text-highlighted);
  }
  .cl-jump-select {
    position: absolute;
    inset: 0;
    width: 100%;
    opacity: 0;
    cursor: pointer;
  }
  .cl-hero-title {
    font-size: 40px;
    line-height: 42px;
  }
  .cl-hero-lede {
    font-size: 16px;
    line-height: 25px;
  }
  .cl-hero {
    padding-bottom: 32px;
  }
  .cl-earlier {
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
    padding: 22px;
    border-style: dashed;
  }
}
@media (min-width: 640px) and (max-width: 1023px) {
  .cl-jump {
    margin-inline: -1.5rem;
    padding-inline: 1.5rem;
  }
}
</style>
