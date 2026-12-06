import {
  getGeneratedExampleArtifacts,
  SHOWCASE_DOMAINS,
  type GeneratedExamplesArtifact,
} from "typed-xlsx-examples";

type ArtifactKind = "buffered" | "streaming" | "table" | "dynamic" | "workflow";

type ArtifactInspectSummary = {
  id: string;
  title: string;
  tags: string[];
  features: string[];
  sheetNames: string[];
  inspectFiles: string[];
};

export type ArtifactCatalogEntry = GeneratedExamplesArtifact & {
  kind: ArtifactKind;
  inspectSummary?: ArtifactInspectSummary;
};

export type ArtifactSourcePane = {
  key: string;
  label: string;
};

const inspectSummaries = import.meta.glob<{ default: ArtifactInspectSummary }>(
  "../../public/generated/examples/showcase/*/artifact/inspect/summary.json",
  {
    eager: true,
  },
);

const inspectSummaryById = Object.fromEntries(
  Object.entries(inspectSummaries).map(([path, module]) => {
    const match = path.match(/showcase\/([^/]+)\/artifact\/inspect\/summary\.json$/);
    return [match?.[1] ?? path, module.default];
  }),
) as Record<string, ArtifactInspectSummary | undefined>;

function inferKindFromArtifact(artifact: GeneratedExamplesArtifact): ArtifactKind {
  if (artifact.features.includes("createWorkbookStream")) return "streaming";
  if (artifact.features.includes("excel-table mode")) return "table";
  if (artifact.features.includes("typed context")) return "dynamic";
  if (artifact.features.includes("validation DSL")) return "workflow";
  return "buffered";
}

/**
 * Grouped by the team that would send the report, in SHOWCASE_DOMAINS order; inside a domain, the
 * fullest report first. The feature tours close the list, the kitchen sink last.
 */
const FEATURED = [
  "monthly-pnl",
  "revenue-review",
  "receivables-aging",
  "customer-statement",
  "expense-claims",
  "multi-currency-invoices",
  "executive-board-pack",
  "report-header",
  "pipeline-forecast-formulas",
  "pipeline-forecast-typescript",
  "quota-attainment",
  "commission-statements",
  "deal-desk-quote-review",
  "renewal-ops-workbook",
  "territory-performance-matrix",
  "streaming-fulfillment-export",
  "inventory-reorder",
  "cycle-count-sheet",
  "project-budget-tracker",
  "native-excel-forecast-table",
  "headcount-report",
  "payroll-register",
  "saas-metrics",
  "product-media-catalog",
  "logical-vs-physical-summary",
  "kitchen-sink",
];
const domainRank = (artifact: GeneratedExamplesArtifact) => {
  const index = SHOWCASE_DOMAINS.findIndex((d) => d.key === artifact.domain);
  return index === -1 ? SHOWCASE_DOMAINS.length : index;
};
const rank = (id: string) => {
  const index = FEATURED.indexOf(id);
  return index === -1 ? FEATURED.length : index;
};

export const artifactCatalog = getGeneratedExampleArtifacts()
  .map((artifact) => ({
    ...artifact,
    kind: inferKindFromArtifact(artifact),
    inspectSummary: inspectSummaryById[artifact.id],
  }))
  .sort(
    (left, right) =>
      domainRank(left) - domainRank(right) ||
      rank(left.id) - rank(right.id) ||
      left.title.localeCompare(right.title),
  ) satisfies ArtifactCatalogEntry[];

export function getArtifactPlaygroundSummary(artifact: ArtifactCatalogEntry) {
  return artifact.preview.playgroundSummary;
}

function normalizeSourceModule(source: string) {
  return source
    .replaceAll("../../src/_shared/faker", "./_shared/faker")
    .replaceAll("../../src/_shared/logo", "./_shared/logo")
    .replaceAll("../../src", "typed-xlsx");
}

const sourcePaneOrder = ["schema.ts", "workbook.ts", "data.ts", "buffered.ts", "stream.ts"];

/**
 * The `changelog-*` examples are small workbooks drawn next to the code on /changelog. They open in
 * the playground from there, but stay out of its gallery and its previous/next navigation.
 */
const galleryCatalog = artifactCatalog.filter((artifact) => !artifact.id.startsWith("changelog-"));

export function getArtifactCatalog() {
  return galleryCatalog;
}

export function findArtifactCatalogEntry(id: string) {
  return artifactCatalog.find((artifact) => artifact.id === id);
}

export function getArtifactSourcePanes(artifact: ArtifactCatalogEntry): ArtifactSourcePane[] {
  return Object.keys(artifact.sourceFiles)
    .sort((left, right) => {
      const leftIndex = sourcePaneOrder.indexOf(left);
      const rightIndex = sourcePaneOrder.indexOf(right);

      if (leftIndex === -1 && rightIndex === -1) return left.localeCompare(right);
      if (leftIndex === -1) return 1;
      if (rightIndex === -1) return -1;
      return leftIndex - rightIndex;
    })
    .map((key) => ({ key, label: key }));
}

export function getArtifactWorkbookUrl(artifact: ArtifactCatalogEntry) {
  return `/generated/examples/showcase/${artifact.reportPath}`;
}

export function getArtifactGithubUrl(artifact: ArtifactCatalogEntry, fileKey?: string) {
  const root = `https://github.com/ChronicStone/typed-xlsx/tree/main/packages/examples/showcase/${artifact.id}`;
  return fileKey ? `${root}/${fileKey}` : root;
}

export function buildArtifactTwoslashSource(artifact: ArtifactCatalogEntry, activeKey: string) {
  const keys = getArtifactSourcePanes(artifact).map((pane) => pane.key);
  const visibleKeys = new Set<string>();
  const sourceFiles = artifact.sourceFiles as Record<string, string | undefined>;

  if (keys.includes("data.ts")) visibleKeys.add("data.ts");
  if (keys.includes("schema.ts") && activeKey !== "data.ts") visibleKeys.add("schema.ts");
  if (keys.includes(activeKey)) visibleKeys.add(activeKey);

  const prefix = `// @filename: node_modules/@faker-js/faker/index.d.ts
export const faker: any;
// ---cut---
// @filename: _shared/faker.ts
export function createShowcaseFaker(_seed: number) {
  return {
    helpers: {
      arrayElement: <T>(values: T[]) => values[0] as T,
      arrayElements: <T>(values: T[], _count?: unknown) => values.slice(0, 1),
      weightedArrayElement: <T>(values: Array<{ weight: number; value: T }>) =>
        values[0]!.value,
    },
    datatype: { boolean: (_options?: unknown) => false },
    number: {
      int: (_options?: unknown) => 0,
      float: (_options?: unknown) => 0,
    },
    string: { alphanumeric: (_options?: unknown) => "SAMPLE" },
    commerce: { productName: () => "Sample Product" },
    company: { name: () => "Sample Company" },
    person: {
      fullName: () => "Sample Person",
      firstName: () => "Sample",
      lastName: () => "Person",
    },
    internet: { email: (_options?: unknown) => "sample@example.com" },
    location: { city: () => "Paris" },
  };
}
// @filename: _shared/logo.ts
export function companyLogo(_brandHex: string, _width?: number, _height?: number) {
  return new Uint8Array();
}`;
  // Build context blocks (hidden) and the active block (visible).
  // The active file's `// @filename:` goes BEFORE `// ---cut---` so the
  // directive is hidden but still sets the virtual-file context for TS.
  const contextBlocks: string[] = [];
  let activeBlock = "";

  for (const key of visibleKeys) {
    const source = normalizeSourceModule(sourceFiles[key] ?? "").trim();
    if (key === activeKey) {
      // @filename before cut → hidden; code after cut → visible
      activeBlock = `// @filename: ${key}\n// ---cut---\n${source}`;
    } else {
      // Entirely hidden (before the final cut)
      contextBlocks.push(`// @filename: ${key}\n${source}`);
    }
  }

  return `${prefix}\n${contextBlocks.join("\n")}\n${activeBlock}`;
}
