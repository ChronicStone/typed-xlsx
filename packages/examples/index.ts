import examplesManifest from "./generated/examples-manifest";

export { SHOWCASE_DOMAINS, SHOWCASE_FEATURES } from "./src/_shared/report-types";

export type {
  GeneratedExamplesArtifact,
  GeneratedExamplesManifest,
  ShowcaseArtifact,
  ShowcaseDatasetProfile,
  ShowcaseDomain,
  ShowcaseFeatureKey,
  ShowcaseMeta,
  ShowcasePreviewConfig,
  ShowcasePreviewKind,
} from "./src/_shared/report-types";

export type {
  PreviewCell,
  PreviewCellVisual,
  PreviewNote,
  PreviewOutline,
  PreviewRun,
  PreviewChart,
  PreviewChartKind,
  PreviewChartSeries,
  PreviewImage,
  PreviewSheet,
  PreviewSheetView,
  PreviewSparkline,
  PreviewStyle,
  PreviewTable,
  PreviewValidation,
  PreviewWorkbook,
} from "./src/_shared/preview-types";

export function getGeneratedExamplesManifest() {
  return examplesManifest;
}

export function getGeneratedExampleArtifacts() {
  return examplesManifest.artifacts;
}

export function findGeneratedExampleArtifact(id: string) {
  return examplesManifest.artifacts.find((artifact) => artifact.id === id);
}
