import corePackage from "../../../../packages/core/package.json";
import type { InjectionKey } from "vue";

/** One hand-written release note: the frontmatter of content/changelog/<version>.md. */
export type ChangelogEntryMeta = {
  version: string;
  date: string;
  type: "major" | "minor" | "patch";
  summary: string;
  install?: string;
  migration?: string;
};

export type ChangelogCounts = {
  new: number;
  breaking: number;
  changed: number;
  fixes: number;
  total: number;
};

export type ChangelogContext = {
  /** `feed`: the compact form on /changelog. `page`: every change in full on the version page. */
  mode: "feed" | "page";
  entry: ChangelogEntryMeta;
  counts: ChangelogCounts;
  path: string;
};

export const changelogContextKey: InjectionKey<ChangelogContext> = Symbol("changelog");
export type ChangelogGroupKind = "new" | "breaking" | "changed" | "fixes";
export const changelogGroupKey: InjectionKey<{ kind: ChangelogGroupKind }> =
  Symbol("changelog-group");

/** "6.0.0" -> "6-0-0", the file name and the URL segment of the version page. */
export const versionSlug = (version: string) => version.replaceAll(".", "-");

const parseDate = (date: string) => new Date(`${date}T12:00:00Z`);

export const formatLongDate = (date: string) =>
  parseDate(date).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

export const formatShortDate = (date: string) =>
  parseDate(date).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export const formatMediumDate = (date: string) =>
  parseDate(date).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

/** Sorts versions newest first. A prerelease (`7.0.0-next.0`) ranks below its release. */
export function compareVersionsDesc(a: string, b: string) {
  const [coreA = "", preA] = a.split("-", 2);
  const [coreB = "", preB] = b.split("-", 2);
  const pa = coreA.split(".").map(Number);
  const pb = coreB.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pb[i] ?? 0) - (pa[i] ?? 0);
    if (d) return d;
  }
  if (preA === undefined || preB === undefined)
    return (preA === undefined ? 0 : 1) - (preB === undefined ? 0 : 1);
  return preB.localeCompare(preA, "en", { numeric: true });
}

/**
 * The typed-xlsx version on npm, as recorded in packages/core/package.json on the branch the docs
 * are built from. An entry for a later version can land on main before its release PR is merged;
 * it stays hidden until that version is published.
 */
export const PUBLISHED_VERSION: string = corePackage.version;

export function isPublished(version: string) {
  return compareVersionsDesc(version, PUBLISHED_VERSION) >= 0;
}

type MinimarkNode = string | [string, Record<string, unknown>, ...MinimarkNode[]];

/**
 * Counts the changes of an entry from its parsed body: every `changelog-feature` is new, and each
 * `changelog-change` counts for the `changelog-group` it sits in. `changed` is a change of default
 * or behavior released in a minor version, shown like a breaking change.
 */
export function countChanges(body: unknown): ChangelogCounts {
  const counts: ChangelogCounts = { new: 0, breaking: 0, changed: 0, fixes: 0, total: 0 };
  const nodes = ((body as { value?: MinimarkNode[] } | undefined)?.value ?? []) as MinimarkNode[];

  const walk = (node: MinimarkNode, group: string | undefined) => {
    if (typeof node === "string" || !Array.isArray(node)) return;
    const [tag, props, ...children] = node;
    let current = group;
    if (tag === "changelog-group") current = String(props?.kind ?? "new");
    if (tag === "changelog-feature") counts.new++;
    if (tag === "changelog-change") {
      if (current === "breaking") counts.breaking++;
      else if (current === "changed") counts.changed++;
      else if (current === "fixes") counts.fixes++;
      else counts.new++;
    }
    for (const child of children) walk(child, current);
  };
  for (const node of nodes) walk(node, undefined);
  counts.total = counts.new + counts.breaking + counts.changed + counts.fixes;
  return counts;
}

/** Splits text on backticks so `code` in a title or summary renders as inline code. */
export function splitInlineCode(text: string) {
  return text.split("`").map((part, index) => ({ code: index % 2 === 1, text: part }));
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * The hand-written changelog starts at 5.0.0. Older releases, frozen history, are shown as the
 * package CHANGELOG.md wrote them, on /changelog/earlier.
 */
export const EARLIER_RELEASES = {
  first: "5.0.0",
  from: "4.3.0",
  /** The package CHANGELOG.md starts here. */
  changelogTo: "1.0.0",
  /** The first published version; 0.x notes live on GitHub releases. */
  to: "0.1.0",
};
