<script setup lang="ts">
/**
 * Releases before the hand-written changelog: the sections of packages/core/CHANGELOG.md below
 * 5.0.0, as changesets wrote them.
 */
import { computed } from "vue";
import changelogSource from "../../../../../packages/core/CHANGELOG.md?raw";
import { EARLIER_RELEASES } from "../../utils/changelog";

const markdown = computed(() => {
  const start = changelogSource.indexOf(`\n## ${EARLIER_RELEASES.from}\n`);
  if (start === -1) return "";
  // Some changesets carry their own "##" headings; keep "##" for version numbers only.
  return changelogSource.slice(start + 1).replace(/^## (?!\d+\.\d+\.\d+\s*$)(.+)$/gm, "#### $1");
});

useSeo({
  title: "Earlier releases",
  description: `typed-xlsx ${EARLIER_RELEASES.from} back to ${EARLIER_RELEASES.to}: the package changelog down to ${EARLIER_RELEASES.changelogTo}, and where the 0.x notes are.`,
  type: "article",
});
</script>

<template>
  <UContainer class="cl-earlier-page docs-shell">
    <NuxtLink to="/changelog" class="cl-back"
      ><UIcon name="i-lucide-arrow-left" class="size-4" /> All releases</NuxtLink
    >
    <header class="cl-earlier-head">
      <h1>Earlier releases</h1>
      <p>
        typed-xlsx {{ EARLIER_RELEASES.from }} back to {{ EARLIER_RELEASES.changelogTo }}, as
        written in the package changelog when each version was published. Versions before 1.0.0 are
        listed <a href="#before-1-0-0" class="cl-inline-link">at the end</a>. Releases from
        {{ EARLIER_RELEASES.first }} on have their own page in the
        <NuxtLink to="/changelog" class="cl-inline-link">changelog</NuxtLink>, with examples.
      </p>
    </header>
    <div class="cl-earlier-body">
      <MDC :value="markdown" tag="div" class="prose" />
    </div>
    <section id="before-1-0-0" class="cl-earlier-before">
      <h2>Before 1.0.0</h2>
      <p>
        The package changelog starts at 1.0.0, the rewrite that replaced the SheetJS-based builder.
        Versions 0.1.0 (December 2023) to 0.2.17 (February 2025) were that first builder, published
        as <code>@chronicstone/typed-xlsx</code>. Their release notes are on
        <a
          href="https://github.com/ChronicStone/typed-xlsx/releases?q=v0.&expanded=true"
          class="cl-inline-link"
          target="_blank"
          rel="noopener"
          >GitHub</a
        >, and the
        <NuxtLink to="/migration/older-versions" class="cl-inline-link"
          >older versions migration guide</NuxtLink
        >
        covers upgrading from them.
      </p>
    </section>
  </UContainer>
</template>

<style scoped>
.cl-earlier-page {
  max-width: 920px;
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
.cl-earlier-head h1 {
  margin: 0 0 12px;
  font-size: 48px;
  line-height: 52px;
  color: var(--ui-text-highlighted);
}
.cl-earlier-head p {
  max-width: 680px;
  margin: 0;
  font-size: 17px;
  line-height: 27px;
  color: var(--ui-text-toned);
}
.cl-inline-link {
  color: var(--ui-primary);
}
.cl-earlier-body {
  margin-top: 40px;
  font-size: 15px;
  line-height: 25px;
  color: var(--ui-text);
  overflow-wrap: anywhere;
}
.cl-earlier-body :deep(h2) {
  margin: 48px 0 12px;
  padding-top: 24px;
  border-top: 1px solid var(--ui-border);
  font-family: var(--font-mono);
  font-size: 28px;
  line-height: 34px;
  font-weight: 700;
  color: var(--ui-text-highlighted);
}
.cl-earlier-body :deep(h3) {
  margin: 20px 0 8px;
  font-size: 13px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--ui-text-muted);
}
.cl-earlier-body :deep(h4) {
  margin: 20px 0 8px;
  font-size: 16px;
  font-weight: 700;
  color: var(--ui-text-highlighted);
}
.cl-earlier-body :deep(p) {
  margin: 8px 0;
}
.cl-earlier-body :deep(ul) {
  margin: 8px 0;
  padding-left: 1.2em;
  list-style: disc;
}
.cl-earlier-body :deep(li) {
  margin: 8px 0;
}
.cl-earlier-body :deep(a) {
  color: var(--ui-primary);
}
.cl-earlier-body :deep(pre) {
  overflow-x: auto;
  padding: 12px 14px;
  border-radius: 8px;
  background: var(--doc-code-bg);
  color: var(--doc-code-ink);
  font-size: 13px;
}
.cl-earlier-before {
  margin-top: 48px;
  padding-top: 24px;
  border-top: 1px solid var(--ui-border);
  font-size: 15px;
  line-height: 25px;
  color: var(--ui-text);
}
.cl-earlier-before h2 {
  margin: 0 0 12px;
  font-size: 28px;
  line-height: 34px;
  font-weight: 700;
  color: var(--ui-text-highlighted);
}
.cl-earlier-before code {
  font-family: var(--font-mono);
  font-size: 0.9em;
}
@media (max-width: 767px) {
  .cl-earlier-head h1 {
    font-size: 36px;
    line-height: 40px;
  }
}
</style>
