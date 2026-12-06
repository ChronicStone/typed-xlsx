/**
 * Every docs page shows what it describes before its first `## ` heading: a workbook preview,
 * a sheet, flow or layer figure, a benchmark chart or an image. A page with nothing to draw opts out
 * in its frontmatter with `visual: false` and a `visualReason`.
 *
 * Run: bun scripts/check-docs-visuals.ts (from apps/docs)
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const contentDir = join(root, "content");
const allowlistPath = join(root, "scripts", "docs-visuals-allowlist.json");

/** Components that draw something. Each opens an MDC block, so it starts a line. */
const VISUAL_BLOCKS = [
  "workbook-preview",
  "sheet-figure",
  "flow-figure",
  "layer-figure",
  "benchmark-chart",
];
const VISUAL_LINE = new RegExp(`^\\s*::(${VISUAL_BLOCKS.join("|")})\\b`);
const IMAGE = /!\[[^\]]*\]\([^)]+\)|<img\s/;

function pages(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name.includes("changelog") ? [] : pages(path);
    return name.endsWith(".md") ? [path] : [];
  });
}

function splitFrontmatter(source: string): { meta: string; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(source);
  return match
    ? { meta: match[1]!, body: source.slice(match[0].length) }
    : { meta: "", body: source };
}

/** A top-level `key: value` from the frontmatter, unquoted. */
function field(meta: string, key: string): string | undefined {
  const match = new RegExp(`^${key}:[ \\t]*(.*)$`, "m").exec(meta);
  return match?.[1]!.trim().replace(/^(["'])(.*)\1$/, "$2");
}

/** The lines before the first `## ` heading, without fenced code. */
function intro(body: string): string[] {
  const lines: string[] = [];
  let fence: string | null = null;
  for (const line of body.split(/\r?\n/)) {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (marker && marker[0] === fence[0] && marker.length >= fence.length) fence = null;
      continue;
    }
    if (marker) {
      fence = marker;
      continue;
    }
    if (/^##\s/.test(line)) break;
    lines.push(line);
  }
  return lines;
}

type Verdict = { ok: true } | { ok: false; reason: string };

function check(path: string): Verdict {
  const { meta, body } = splitFrontmatter(readFileSync(path, "utf8"));
  if (field(meta, "visual") === "false") {
    return field(meta, "visualReason")
      ? { ok: true }
      : { ok: false, reason: "has `visual: false` but no `visualReason`" };
  }
  const lines = intro(body);
  if (lines.some((line) => VISUAL_LINE.test(line) || IMAGE.test(line))) return { ok: true };
  return {
    ok: false,
    reason: "no visual before the first `## ` heading",
  };
}

const toKey = (path: string) => relative(root, path).split(sep).join("/");

const allowlist = new Set<string>(
  existsSync(allowlistPath) ? (JSON.parse(readFileSync(allowlistPath, "utf8")) as string[]) : [],
);

// The root index.md is the landing page, not a docs page.
const files = pages(contentDir)
  .sort()
  .filter((path) => toKey(path) !== "content/index.md");
const failures: string[] = [];
const stale: string[] = [];
let allowed = 0;

for (const path of files) {
  const key = toKey(path);
  const verdict = check(path);
  if (allowlist.has(key)) {
    if (verdict.ok) stale.push(key);
    else allowed += 1;
    continue;
  }
  if (!verdict.ok) failures.push(`  ${key}: ${verdict.reason}`);
}

for (const key of allowlist) {
  if (!files.some((path) => toKey(path) === key)) stale.push(key);
}

if (failures.length) {
  console.error(`Docs pages without an intro visual (${failures.length}):\n${failures.join("\n")}`);
  console.error(
    `\nShow the page's concept before its first \`## \`: ::workbook-preview of a generated example, ::sheet-figure, ::flow-figure, ::layer-figure, ::benchmark-chart or an image. A page with nothing to draw sets \`visual: false\` and \`visualReason\` in its frontmatter. See "Docs visuals" in AGENTS.md.`,
  );
}
if (stale.length) {
  console.error(
    `Remove from scripts/docs-visuals-allowlist.json, these pass or no longer exist:\n${stale.map((key) => `  ${key}`).join("\n")}`,
  );
}
if (failures.length || stale.length) process.exit(1);

console.log(
  `Docs visuals: ${files.length - allowed} pages pass${allowed ? `, ${allowed} allowlisted` : ""}.`,
);
