export default defineNuxtConfig({
  extends: ["./layer"],
  // Vercel Web Analytics: cookieless page views, read in the Vercel dashboard (Analytics tab).
  // Free on the Hobby plan up to 50k events a month; collects nothing outside Vercel deployments.
  modules: ["@vercel/analytics/nuxt"],
  vue: {
    runtimeCompiler: true,
  },
  // PostHog (product analytics, app/plugins/posthog.client.ts) reads these at build time. Unset locally,
  // so dev sends nothing; set in the Vercel project for production.
  runtimeConfig: {
    public: {
      posthog: {
        projectToken: process.env.NUXT_PUBLIC_POSTHOG_PROJECT_TOKEN,
        host: process.env.NUXT_PUBLIC_POSTHOG_HOST,
      },
    },
  },
  // Static copies of the landing fonts for the share-card renderer (satori cannot read the variable
  // Google fonts the site loads). Separate family names keep them away from the site's own Archivo.
  fonts: {
    families: [
      { name: "OG Archivo", provider: "local", global: true, weights: [400, 800] },
      { name: "OG Mono", provider: "local", global: true, weights: [400, 700] },
    ],
  },
  site: {
    name: "typed-xlsx",
    url: "https://typed-xlsx.chronicstone.dev",
  },
  // The docs deploy as static files, so there is no server to answer /mcp. Keeping the module on
  // would advertise a dead MCP endpoint in llms.txt.
  mcp: { enabled: false },
  // pages moved or removed over the docs restructures keep their old URLs (and search rankings) working.
  // Keep in sync with the `redirects` in the root vercel.json, which serves them as real 301s in production.
  routeRules: {
    "/formulas/row-model": { redirect: { to: "/core-concepts/row-model", statusCode: 301 } },
    "/formulas/summary-formulas": { redirect: { to: "/reports/summary-rows", statusCode: 301 } },
    "/getting-started/key-benefits-and-why": {
      redirect: { to: "/getting-started/introduction", statusCode: 301 },
    },
    "/schema-builder/create-schema": {
      redirect: { to: "/columns/defining-columns", statusCode: 301 },
    },
    "/schema-builder/build-schema": {
      redirect: { to: "/columns/defining-columns", statusCode: 301 },
    },
    "/schema-builder/columns": { redirect: { to: "/columns/defining-columns", statusCode: 301 } },
    "/schema-builder/dynamic-columns": {
      redirect: { to: "/columns/dynamic-columns", statusCode: 301 },
    },
    "/schema-builder/reusable-formatters": {
      redirect: { to: "/columns/defining-columns", statusCode: 301 },
    },
    "/schema-builder/reusable-transformers": {
      redirect: { to: "/columns/defining-columns", statusCode: 301 },
    },
    "/file-builder/create-file-builder": {
      redirect: { to: "/workbook/building-workbooks", statusCode: 301 },
    },
    "/file-builder/define-sheets": {
      redirect: { to: "/workbook/building-workbooks", statusCode: 301 },
    },
    "/file-builder/define-tables": {
      redirect: { to: "/workbook/building-workbooks", statusCode: 301 },
    },
    "/file-builder/build-excel-file": {
      redirect: { to: "/workbook/building-workbooks", statusCode: 301 },
    },
    // 6.0 docs restructure
    "/columns/badges-and-checkboxes": {
      redirect: { to: "/cell-types/badges-and-checkboxes", statusCode: 301 },
    },
    "/columns/hyperlinks": { redirect: { to: "/cell-types/hyperlinks", statusCode: 301 } },
    "/columns/images": { redirect: { to: "/cell-types/images", statusCode: 301 } },
    "/columns/sparklines": { redirect: { to: "/cell-types/sparklines", statusCode: 301 } },
    "/columns/notes": { redirect: { to: "/cell-types/notes", statusCode: 301 } },
    "/columns/rich-text": { redirect: { to: "/cell-types/rich-text", statusCode: 301 } },
    "/columns/summary-rows": { redirect: { to: "/reports/summary-rows", statusCode: 301 } },
    "/charts/pivot-tables": { redirect: { to: "/pivots/overview", statusCode: 301 } },
    "/workbook/web-frameworks": { redirect: { to: "/recipes/web-frameworks", statusCode: 301 } },
    "/streaming/stream-examples": {
      redirect: { to: "/recipes/streaming-pipelines", statusCode: 301 },
    },
    "/performance/benchmarks": { redirect: { to: "/streaming/benchmarks", statusCode: 301 } },
    "/performance/large-exports": { redirect: { to: "/streaming/memory-tuning", statusCode: 301 } },
    "/migration/v0-to-v1": {
      redirect: { to: "/migration/older-versions#v0-to-v1", statusCode: 301 },
    },
    "/migration/v1-to-v2": {
      redirect: { to: "/migration/older-versions#v1-to-v2", statusCode: 301 },
    },
    "/migration/v2-to-typed-xlsx": {
      redirect: { to: "/migration/older-versions#v2-to-typed-xlsx", statusCode: 301 },
    },
  },
});
