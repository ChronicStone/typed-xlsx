#!/usr/bin/env node
/**
 * Fails when the version in packages/core/package.json has no changelog entry, or when an entry
 * in apps/docs/content/changelog is malformed.
 *
 * Runs in PR CI and in the Release workflow before publish. The release PR opened by changesets
 * bumps the version, so that PR fails here until its entry is added (see AGENTS.md, "Changelog").
 *
 *   node apps/docs/scripts/check-changelog.mjs
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const entriesDir = join(root, "apps/docs/content/changelog");
const corePackage = join(root, "packages/core/package.json");
const TYPES = ["major", "minor", "patch"];
const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-[\w.]+)?$/;

const errors = [];
const fail = (file, message) => errors.push(`${relative(root, file)}: ${message}`);

/** The frontmatter of an entry as flat key/value strings, or null when there is none. */
function readFrontmatter(source) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(source);
  if (!match) return null;
  const data = {};
  for (const line of match[1].split(/\r?\n/)) {
    const pair = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (!pair) continue;
    data[pair[1]] = pair[2].trim().replace(/^(["'])(.*)\1$/, "$2");
  }
  return { data, body: match[2] };
}

/** "major" for x.0.0, "minor" for x.y.0, "patch" otherwise. */
function bumpOf(version) {
  const [, , minor, patch] = SEMVER.exec(version) ?? [];
  if (patch !== "0") return "patch";
  return minor === "0" ? "major" : "minor";
}

const slugOf = (version) => version.replaceAll(".", "-");

function checkEntry(file) {
  const parsed = readFrontmatter(readFileSync(file, "utf8"));
  if (!parsed) return fail(file, "missing the --- frontmatter block");
  const { data, body } = parsed;
  for (const key of ["title", "description", "version", "date", "type", "summary"]) {
    if (!data[key]) fail(file, `frontmatter needs "${key}"`);
  }
  if (!data.version) return;
  if (!SEMVER.test(data.version)) fail(file, `version "${data.version}" is not x.y.z`);
  const expectedName = `${slugOf(data.version)}.md`;
  if (!file.endsWith(`/${expectedName}`)) {
    fail(file, `an entry for ${data.version} must be named ${expectedName}`);
  }
  if (data.date && !/^\d{4}-\d{2}-\d{2}$/.test(data.date)) {
    fail(file, `date "${data.date}" must be YYYY-MM-DD`);
  }
  if (data.type && !TYPES.includes(data.type)) {
    fail(file, `type "${data.type}" must be one of ${TYPES.join(", ")}`);
  } else if (data.type && SEMVER.test(data.version) && data.type !== bumpOf(data.version)) {
    fail(file, `type is "${data.type}" but ${data.version} is a ${bumpOf(data.version)} release`);
  }
  if (!/::changelog-(feature|group)\b/.test(body)) {
    fail(file, "the body needs at least one ::changelog-feature or ::changelog-group block");
  }
  if (data.type !== "patch" && !data.install) {
    fail(file, 'major and minor entries need "install", e.g. npm i typed-xlsx@6.1');
  }
}

const files = existsSync(entriesDir)
  ? readdirSync(entriesDir)
      .filter((name) => name.endsWith(".md"))
      .map((name) => join(entriesDir, name))
  : [];
for (const file of files) checkEntry(file);

const { version } = JSON.parse(readFileSync(corePackage, "utf8"));
const expected = join(entriesDir, `${slugOf(version)}.md`);
if (version.includes("-")) {
  console.log(`check:changelog: ${version} is a prerelease, no entry required.`);
} else if (!existsSync(expected)) {
  errors.unshift(
    [
      `typed-xlsx ${version} has no changelog entry.`,
      `Add ${relative(root, expected)} in its own docs(changelog) PR to main. The docs hide it until ${version} is published.`,
      "Changesets rebuilds its release PR whenever main changes, so a commit pushed to that PR can be dropped.",
      `Copy the latest entry in ${relative(root, entriesDir)}/ and follow AGENTS.md, section "Changelog":`,
      `frontmatter (version: "${version}", date, type: ${bumpOf(version)}, summary, install), then`,
      "::changelog-feature blocks with code and a real workbook for headline features, and a",
      "::changelog-group block per kind (new, breaking, changed, fixes) listing every changeset.",
    ].join("\n  "),
  );
}

if (errors.length > 0) {
  console.error(`check:changelog failed:\n\n- ${errors.join("\n- ")}\n`);
  process.exit(1);
}
console.log(`check:changelog: ${files.length} entries are valid, ${version} has one.`);
