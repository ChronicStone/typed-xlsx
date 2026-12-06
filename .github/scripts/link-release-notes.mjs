#!/usr/bin/env node
/**
 * After changesets publishes, puts a link to the docs changelog page at the top of the
 * typed-xlsx GitHub release: "Release notes with examples: <url>".
 *
 * Reads PUBLISHED_PACKAGES, the publishedPackages output of changesets/action:
 *   [{ "name": "typed-xlsx", "version": "6.1.0" }]
 * Needs GH_TOKEN for the gh CLI. Running it twice leaves the release unchanged.
 * DRY_RUN=1 prints the new release body instead of editing the release.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const DOCS = "https://typed-xlsx.chronicstone.dev/changelog";
const PACKAGE = "typed-xlsx";
const dryRun = process.env.DRY_RUN === "1";

const published = JSON.parse(process.env.PUBLISHED_PACKAGES || "[]");
const release = published.find((p) => p.name === PACKAGE);
if (!release) {
  console.log(`${PACKAGE} was not published in this run, nothing to link.`);
  process.exit(0);
}

const tag = `${PACKAGE}@${release.version}`;
const url = `${DOCS}/${release.version.replaceAll(".", "-")}`;
const line = `Release notes with examples: ${url}`;

const gh = (...args) => execFileSync("gh", args, { encoding: "utf8" });
const body =
  dryRun && process.env.RELEASE_BODY !== undefined
    ? process.env.RELEASE_BODY
    : gh("release", "view", tag, "--json", "body", "--jq", ".body");

if (body.includes(line)) {
  console.log(`${tag} already links to ${url}.`);
  process.exit(0);
}

const next = `${line}\n\n${body.trimStart()}`;
if (dryRun) {
  console.log(`DRY_RUN: would set the ${tag} release body to:\n\n${next}`);
  process.exit(0);
}

const file = join(mkdtempSync(join(tmpdir(), "release-notes-")), "body.md");
writeFileSync(file, next);
gh("release", "edit", tag, "--notes-file", file);
console.log(`${tag} now links to ${url}.`);
