import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { DOMParser } from "@xmldom/xmldom";
import { unzipSync } from "fflate";
import { writeArtifactPreview } from "./build-previews";
import {
  SHOWCASE_DOMAINS,
  SHOWCASE_FEATURES,
  type GeneratedExamplesArtifact,
  type GeneratedExamplesManifest,
  type ShowcaseFeatureKey,
  type ShowcaseMeta,
} from "../src/_shared/report-types";

const examplesRoot = path.resolve(import.meta.dirname, "..");
const showcaseRoot = path.join(examplesRoot, "showcase");
const generatedRoot = path.join(examplesRoot, "generated");

function ensureDir(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
}

function readUtf8(filePath: string) {
  return fs.readFileSync(filePath, "utf8");
}

function toTypeScriptModule(manifest: GeneratedExamplesManifest) {
  return [
    'import type { GeneratedExamplesManifest } from "../src/_shared/report-types";',
    "",
    `export const generatedExamplesManifest = ${JSON.stringify(manifest, null, 2)} satisfies GeneratedExamplesManifest;`,
    "",
    "export default generatedExamplesManifest;",
    "",
  ].join("\n");
}

function unzipWorkbookEntries(bytes: Uint8Array | Buffer) {
  const archive = unzipSync(Buffer.from(bytes));

  return new Map(
    Object.entries(archive).map(([entry, content]) => [
      entry,
      Buffer.from(content).toString("utf8"),
    ]),
  );
}

function listSheetEntries(entries: Map<string, string>) {
  return [...entries.keys()]
    .filter((entry) => /^xl\/worksheets\/sheet\d+\.xml$/.test(entry))
    .sort();
}

function listSheetNames(workbookXml: string) {
  const doc = new DOMParser().parseFromString(workbookXml, "application/xml");
  const nodes = doc.getElementsByTagName("sheet");
  return Array.from(
    { length: nodes.length },
    (_, index) => nodes[index]?.getAttribute("name") || "",
  );
}

function collectSourceFiles(reportDir: string) {
  return Object.fromEntries(
    ["data.ts", "schema.ts", "workbook.ts", "stream.ts"]
      .filter((file) => fs.existsSync(path.join(reportDir, file)))
      .map((file) => [file, readUtf8(path.join(reportDir, file))]),
  );
}

/**
 * The playground shows a sheet's XML and reads cells from it. A 10,000-row sheet is megabytes of
 * XML, so its copy keeps the rows the preview draws (the first 120 and the last 6, as in
 * build-previews) and says how many it left out; the downloadable file has them all.
 */
function trimSheetRows(xml: string, head = 120, tail = 6) {
  const rows = [...xml.matchAll(/<row\b[^>]*\br="(\d+)"[^>]*(?:\/>|>[\s\S]*?<\/row>)/g)];
  if (rows.length <= head + tail + 74) return xml;
  const first = rows[head]!;
  const last = rows[rows.length - tail - 1]!;
  const left = rows.length - head - tail;
  const start = first.index!;
  const end = last.index! + last[0].length;
  const note = `<!-- ${left.toLocaleString("en-US")} rows (${first[1]} to ${last[1]}) left out of this view. Download the .xlsx for every row. -->`;
  return xml.slice(0, start) + note + xml.slice(end);
}

function writeInspectArtifacts(
  reportDir: string,
  meta: ShowcaseMeta,
  entries: Map<string, string>,
) {
  const inspectDir = path.join(reportDir, "artifact", "inspect");

  const sheetEntries = listSheetEntries(entries);
  const worksheetRelationshipEntries = [...entries.keys()]
    .filter((entry) => /^xl\/worksheets\/_rels\/sheet\d+\.xml\.rels$/.test(entry))
    .sort();
  const drawingEntries = [...entries.keys()]
    .filter((entry) => /^xl\/drawings\/drawing\d+\.xml$/.test(entry))
    .sort();
  const drawingRelationshipEntries = [...entries.keys()]
    .filter((entry) => /^xl\/drawings\/_rels\/drawing\d+\.xml\.rels$/.test(entry))
    .sort();
  const featurePropertyBagEntries = [...entries.keys()]
    .filter((entry) => entry === "xl/featurePropertyBag/featurePropertyBag.xml")
    .sort();
  const inspectEntries = [
    { source: "[Content_Types].xml", file: "content-types.xml" },
    { source: "xl/workbook.xml", file: "workbook.xml" },
    { source: "xl/styles.xml", file: "styles.xml" },
    { source: "xl/sharedStrings.xml", file: "shared-strings.xml" },
    ...featurePropertyBagEntries.map((entry) => ({
      source: entry,
      file: "feature-property-bag.xml",
    })),
    ...sheetEntries.map((entry) => ({ source: entry, file: path.basename(entry) })),
    ...worksheetRelationshipEntries.map((entry) => ({
      source: entry,
      file: `worksheets/${path.basename(entry)}`,
    })),
    ...drawingEntries.map((entry) => ({ source: entry, file: `drawings/${path.basename(entry)}` })),
    ...drawingRelationshipEntries.map((entry) => ({
      source: entry,
      file: `drawings/${path.basename(entry)}`,
    })),
  ].filter(({ source }) => entries.has(source));

  fs.rmSync(inspectDir, { recursive: true, force: true });
  ensureDir(inspectDir);
  for (const entry of inspectEntries) {
    const target = path.join(inspectDir, entry.file);
    ensureDir(path.dirname(target));
    const xml = entries.get(entry.source) || "";
    fs.writeFileSync(target, sheetEntries.includes(entry.source) ? trimSheetRows(xml) : xml);
  }

  const workbookXml = entries.get("xl/workbook.xml") || "";

  fs.writeFileSync(
    path.join(inspectDir, "summary.json"),
    JSON.stringify(
      {
        id: meta.id,
        title: meta.title,
        tags: meta.tags,
        features: meta.features,
        sheetNames: listSheetNames(workbookXml),
        inspectFiles: [...inspectEntries.map((entry) => entry.file)],
      },
      null,
      2,
    ),
  );
}

type WorkbookBytes = Uint8Array | Buffer;
type Builder = () => Promise<WorkbookBytes> | WorkbookBytes;

async function loadBuilder(reportDir: string) {
  const streamModule = path.join(reportDir, "stream.ts");
  const workbookModule = path.join(reportDir, "workbook.ts");
  const modulePath = fs.existsSync(streamModule) ? streamModule : workbookModule;

  if (!fs.existsSync(modulePath)) {
    throw new Error(`Missing artifact builder in ${reportDir}`);
  }

  const mod = await import(pathToFileURL(modulePath).href);
  if (typeof mod.buildArtifact !== "function") {
    throw new Error(`Expected buildArtifact export in ${modulePath}`);
  }

  return {
    buildArtifact: mod.buildArtifact as Builder,
    // An encrypted example also exports the same workbook before encryption, for the preview.
    buildPreviewArtifact: mod.buildPreviewArtifact as Builder | undefined,
  };
}

function checkMeta(meta: ShowcaseMeta, reportDir: string) {
  const problems: string[] = [];
  if (meta.id !== path.basename(reportDir)) problems.push(`id "${meta.id}" is not the folder name`);
  if (!SHOWCASE_DOMAINS.some((d) => d.key === meta.domain))
    problems.push(`unknown domain "${meta.domain}"`);
  for (const key of meta.covers ?? []) {
    if (!(key in SHOWCASE_FEATURES)) problems.push(`unknown covers key "${key}"`);
  }
  if (!meta.covers?.length) problems.push("covers is empty");
  if (meta.encryption && !meta.covers.includes("encryption"))
    problems.push('an encrypted example covers "encryption"');
  if (problems.length) throw new Error(`${meta.id}/meta.json: ${problems.join("; ")}`);
}

/** Prints which example shows each feature, and fails when a required one has none. */
function checkCoverage(artifacts: GeneratedExamplesArtifact[], strict: boolean) {
  const missing: string[] = [];
  const lines: string[] = [];
  for (const [key, feature] of Object.entries(SHOWCASE_FEATURES)) {
    const ids = artifacts
      .filter((a) => a.covers.includes(key as ShowcaseFeatureKey))
      .map((a) => a.id);
    if (!ids.length && feature.required) missing.push(key);
    lines.push(`  ${key.padEnd(20)} ${String(ids.length).padStart(2)}  ${ids.join(", ")}`);
  }
  console.log(`Feature coverage (${artifacts.length} examples):\n${lines.join("\n")}`);
  if (missing.length && strict) {
    throw new Error(`No example shows these features: ${missing.join(", ")}`);
  }
}

async function main() {
  ensureDir(generatedRoot);

  // `bun run build -- monthly-pnl payroll-register` rebuilds those only and keeps the others.
  const only = new Set(process.argv.slice(2).filter((arg) => !arg.startsWith("-")));
  const manifestPath = path.join(generatedRoot, "examples-manifest.json");
  const previous: GeneratedExamplesArtifact[] =
    only.size && fs.existsSync(manifestPath)
      ? (JSON.parse(readUtf8(manifestPath)) as GeneratedExamplesManifest).artifacts
      : [];

  const artifacts: GeneratedExamplesArtifact[] = [];
  const reportDirs = fs
    .readdirSync(showcaseRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(showcaseRoot, entry.name))
    .filter((dir) => fs.existsSync(path.join(dir, "meta.json")))
    .sort();

  for (const reportDir of reportDirs) {
    const meta = JSON.parse(readUtf8(path.join(reportDir, "meta.json"))) as ShowcaseMeta;
    checkMeta(meta, reportDir);
    if (only.size && !only.has(meta.id)) {
      // Keep its built files, with the meta as it is now.
      const kept = previous.find((a) => a.id === meta.id);
      if (kept) artifacts.push({ ...kept, ...meta, sourceFiles: collectSourceFiles(reportDir) });
      continue;
    }

    const started = performance.now();
    const { buildArtifact, buildPreviewArtifact } = await loadBuilder(reportDir);
    const workbookBytes = await buildArtifact();
    const artifactPath = path.join(reportDir, meta.artifactFile);

    if (meta.encryption && !buildPreviewArtifact) {
      throw new Error(`${meta.id}: an encrypted example exports buildPreviewArtifact()`);
    }
    const previewBytes = buildPreviewArtifact
      ? new Uint8Array(await buildPreviewArtifact())
      : undefined;

    ensureDir(path.dirname(artifactPath));
    fs.writeFileSync(artifactPath, workbookBytes);

    const entries = unzipWorkbookEntries(previewBytes ?? workbookBytes);
    writeInspectArtifacts(reportDir, meta, entries);
    writeArtifactPreview(reportDir, meta.artifactFile, previewBytes);
    console.log(
      `${meta.id}: ${(workbookBytes.length / 1024).toFixed(1)} KB in ${Math.round(performance.now() - started)} ms`,
    );

    artifacts.push({
      id: meta.id,
      domain: meta.domain,
      covers: meta.covers,
      ...(meta.encryption ? { encryption: meta.encryption } : {}),
      title: meta.title,
      description: meta.description,
      developerHook: meta.developerHook,
      tags: meta.tags,
      features: meta.features,
      datasetProfile: meta.datasetProfile,
      artifactFile: meta.artifactFile,
      primarySourceFile: meta.primarySourceFile,
      supportsStreaming: meta.supportsStreaming,
      preview: meta.preview,
      reportPath: `${meta.id}/${meta.artifactFile}`,
      inspectPath: `${meta.id}/artifact/inspect/summary.json`,
      sourceFiles: collectSourceFiles(reportDir),
    });
  }

  checkCoverage(artifacts, only.size === 0);

  const manifest: GeneratedExamplesManifest = {
    generatedAt: new Date().toISOString(),
    artifacts,
  };

  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  fs.writeFileSync(path.join(generatedRoot, "examples-manifest.ts"), toTypeScriptModule(manifest));
}

await main();
