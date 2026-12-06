export type ShowcaseDatasetProfile = "small" | "medium" | "large";

export type ShowcasePreviewKind = "table" | "workflow" | "matrix" | "board" | "stream";

export type ShowcasePreviewConfig = {
  kind: ShowcasePreviewKind;
  accentClass: string;
  landingEyebrow: string;
  playgroundSummary: string;
};

/** The team that would send the report: the playground groups examples by it. */
export type ShowcaseDomain = "finance" | "sales" | "operations" | "people" | "product" | "tour";

export const SHOWCASE_DOMAINS: Array<{ key: ShowcaseDomain; label: string }> = [
  { key: "finance", label: "Finance" },
  { key: "sales", label: "Sales" },
  { key: "operations", label: "Operations" },
  { key: "people", label: "People" },
  { key: "product", label: "Product" },
  { key: "tour", label: "Feature tours" },
];

/**
 * What an example shows, as keys the playground filters on and the generator checks: every
 * `required` feature must appear in at least one example, or `examples:build` fails.
 */
export const SHOWCASE_FEATURES = {
  "block-header": {
    label: "Header block: logo, title, fields",
    group: "Header blocks",
    required: true,
  },
  "block-logo": { label: "Block logo", group: "Header blocks", required: true },
  "kpi-formula": { label: "KPI as an Excel formula", group: "Header blocks", required: true },
  "kpi-reduce": {
    label: "KPI computed in TypeScript (reduce)",
    group: "Header blocks",
    required: true,
  },
  "kpi-static": { label: "KPI as a static value", group: "Header blocks", required: true },
  "block-place": { label: "Block below or beside a table", group: "Header blocks", required: true },
  "group-subtotals": {
    label: "Grouped rows with subtotals",
    group: "Grouped rows",
    required: true,
  },
  "group-collapsed": { label: "Groups written folded", group: "Grouped rows", required: true },
  "group-levels": { label: "Several group levels", group: "Grouped rows", required: true },
  "group-page-break": { label: "A printed page per group", group: "Grouped rows", required: true },
  "group-subtotal-label": {
    label: "Subtotal rows labelled per group",
    group: "Grouped rows",
    required: true,
  },
  "cross-lookup": {
    label: "Lookup into another table",
    group: "Cross-table formulas",
    required: true,
  },
  "cross-aggregate": {
    label: "SUMIF / COUNTIF over another table",
    group: "Cross-table formulas",
    required: true,
  },
  "cross-summary": {
    label: "Totals that read other totals",
    group: "Cross-table formulas",
    required: true,
  },
  "list-from-table": {
    label: "Dropdown fed by another table",
    group: "Cross-table formulas",
    required: true,
  },
  "row-style": { label: "Row style computed at export", group: "Styling", required: true },
  "row-conditional": { label: "Conditional row style in Excel", group: "Styling", required: true },
  "icon-set": { label: "Icon sets", group: "Styling", required: true },
  "hex-colors": { label: "Hex colors", group: "Styling", required: true },
  "column-place": { label: "Column place", group: "Layout", required: true },
  "sheet-place": { label: "Sheet place", group: "Layout", required: true },
  "print-area": { label: "Print area and page breaks by id", group: "Layout", required: true },
  "numeric-text": {
    label: "Numbers stored as text, no green triangle",
    group: "Layout",
    required: true,
  },
  "rich-text": {
    label: "Rich text: several fonts in one cell",
    group: "Cell content",
    required: true,
  },
  "cell-notes": { label: "Notes on cells and headers", group: "Cell content", required: true },
  "time-zone": { label: "Dates written in a time zone", group: "Cell content", required: true },
  encryption: { label: "Password to open", group: "Output", required: true },
  streaming: { label: "Streamed", group: "Output", required: true },
  "stream-strings": {
    label: "How a stream stores text (strings option)",
    group: "Output",
    required: true,
  },
  "row-ctx": { label: "(row, ctx) accessors", group: "Computed in TypeScript", required: true },
  "computed-excel": {
    label: "Values computed by Excel formulas",
    group: "Computed in Excel",
    required: true,
  },
  "computed-typescript": {
    label: "Values computed in TypeScript",
    group: "Computed in TypeScript",
    required: true,
  },
  "pivot-chart": { label: "Pivot tables and charts", group: "Charts and pivots", required: false },
  "excel-table": { label: "Native Excel tables", group: "Excel tables", required: false },
  validation: { label: "Input cells and validation", group: "Inputs", required: false },
  renderers: {
    label: "Badges, checkboxes, sparklines, images",
    group: "Renderers",
    required: false,
  },
  "sub-rows": { label: "Sub-row expansion", group: "Sub-rows", required: false },
} as const satisfies Record<string, { label: string; group: string; required: boolean }>;

export type ShowcaseFeatureKey = keyof typeof SHOWCASE_FEATURES;

export type ShowcaseMeta = {
  id: string;
  domain: ShowcaseDomain;
  /** Feature keys this example shows, for the playground filters and the coverage check. */
  covers: ShowcaseFeatureKey[];
  /** Set when the downloadable file asks for a password to open. */
  encryption?: { password: string };
  title: string;
  description: string;
  developerHook: string;
  tags: string[];
  features: string[];
  datasetProfile: ShowcaseDatasetProfile;
  artifactFile: string;
  primarySourceFile: string;
  supportsStreaming?: boolean;
  preview: ShowcasePreviewConfig;
};

export type GeneratedExamplesArtifact = ShowcaseMeta & {
  reportPath: string;
  inspectPath: string;
  sourceFiles: Record<string, string | undefined>;
};

export type GeneratedExamplesManifest = {
  generatedAt: string;
  artifacts: GeneratedExamplesArtifact[];
};

export type ShowcaseArtifact = {
  meta: ShowcaseMeta;
  reportDir: string;
  workbook: Uint8Array | Buffer;
};
