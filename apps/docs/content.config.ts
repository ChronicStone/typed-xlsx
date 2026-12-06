import type { DefinedCollection } from "@nuxt/content";
import { defineContentConfig, defineCollection, z } from "@nuxt/content";
import { useNuxt } from "@nuxt/kit";
import { joinURL } from "ufo";

const { options } = useNuxt();
const cwd = joinURL(options.rootDir, "content");
const locales = options.i18n?.locales;

const hasLandingPage = false;

const createDocsSchema = () =>
  z.object({
    links: z
      .array(
        z.object({
          label: z.string(),
          icon: z.string(),
          to: z.string(),
          target: z.string().optional(),
        }),
      )
      .optional(),
    /** false for a page with nothing to draw; scripts/check-docs-visuals.ts then needs visualReason */
    visual: z.boolean().optional(),
    visualReason: z.string().optional(),
  });

let collections: Record<string, DefinedCollection>;

if (locales && Array.isArray(locales)) {
  collections = {};

  for (const locale of locales) {
    const code = (typeof locale === "string" ? locale : locale.code).replace("-", "_");

    if (!hasLandingPage) {
      collections[`landing_${code}`] = defineCollection({
        type: "page",
        source: {
          cwd,
          include: `${code}/index.md`,
        },
      });
    }

    collections[`docs_${code}`] = defineCollection({
      type: "page",
      source: {
        cwd,
        include: `${code}/**/*`,
        prefix: `/${code}`,
        exclude: [`${code}/index.md`],
      },
      schema: createDocsSchema(),
    });
  }
} else {
  collections = {
    docs: defineCollection({
      type: "page",
      source: {
        cwd,
        include: "**",
        prefix: "/",
        exclude: ["index.md", "changelog/**"],
      },
      schema: createDocsSchema(),
    }),
    landing: defineCollection({
      type: "page",
      source: {
        cwd,
        include: "index.md",
      },
    }),
  };
}

/**
 * Hand-written release notes, one file per version: content/changelog/6-0-0.md is /changelog/6-0-0.
 * `bun run check:changelog` fails when the version in packages/core/package.json has no file here.
 */
collections.changelog = defineCollection({
  type: "page",
  source: {
    cwd,
    include: "changelog/*.md",
    prefix: "/changelog",
  },
  schema: z.object({
    version: z.string(),
    date: z.string(),
    type: z.enum(["major", "minor", "patch"]),
    summary: z.string(),
    install: z.string().optional(),
    migration: z.string().optional(),
  }),
});

export default defineContentConfig({ collections });
