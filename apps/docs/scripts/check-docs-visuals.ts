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
const manifestPath = join(
  root,
  "..",
  "..",
  "packages",
  "examples",
  "generated",
  "examples-manifest.json",
);
const artifactIds = new Set<string>(
  existsSync(manifestPath)
    ? (
        JSON.parse(readFileSync(manifestPath, "utf8")) as { artifacts: { id: string }[] }
      ).artifacts.map((artifact) => artifact.id)
    : [],
);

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
  return match?.[1]!
    .replace(/\s+#.*$/, "")
    .trim()
    .replace(/^(["'])(.*)\1$/, "$2");
}

/** The lines before the first `## ` heading, without fenced code. */
function intro(body: string): string[] {
  const lines: string[] = [];
  let fence: string | null = null;
  const visible = body.replace(/<!--[\s\S]*?-->/g, "");
  for (const line of visible.split(/\r?\n/)) {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      // A closing fence carries no info string.
      const closes = marker && marker[0] === fence[0] && marker.length >= fence.length;
      if (closes && line.trim() === marker) fence = null;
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
  const unknown = lines
    .map((line) => /^\s*::workbook-preview\{[^}]*\bartifact="([^"]+)"/.exec(line)?.[1])
    .find((id) => id !== undefined && artifactIds.size > 0 && !artifactIds.has(id));
  if (unknown)
    return { ok: false, reason: `::workbook-preview names an unknown artifact "${unknown}"` };
  if (lines.some((line) => VISUAL_LINE.test(line) || IMAGE.test(line))) return { ok: true };
  return {
    ok: false,
    reason: "no visual before the first `## ` heading",
  };
}

const toKey = (path: string) => relative(root, path).split(sep).join("/");

// The root index.md is the landing page, not a docs page.
const files = pages(contentDir)
  .sort()
  .filter((path) => toKey(path) !== "content/index.md");
const failures: string[] = [];

for (const path of files) {
  const verdict = check(path);
  if (!verdict.ok) failures.push(`  ${toKey(path)}: ${verdict.reason}`);
}

if (failures.length) {
  console.error(`Docs pages without an intro visual (${failures.length}):\n${failures.join("\n")}`);
  console.error(
    `\nShow the page's concept before its first \`## \`: ::workbook-preview of a generated example, ::sheet-figure, ::flow-figure, ::layer-figure, ::benchmark-chart or an image. A page with nothing to draw sets \`visual: false\` and \`visualReason\` in its frontmatter. See "Docs visuals" in AGENTS.md.`,
  );
  process.exit(1);
}

console.log(`Docs visuals: ${files.length} pages pass.`);
