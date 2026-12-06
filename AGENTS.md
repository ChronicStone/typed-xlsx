# Agent Rules

## Commits

- Follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/).
- Always use a scope: `type(scope): subject`
- Keep subjects short, imperative, and without a trailing period.
- Prefer narrow scopes such as `core`, `docs`, `landing`, `filters`, `twoslash`, `release`, `ci`, or `monorepo`.

## Docs

- Use Twoslash for code examples when setting up or updating docs examples.
- Make sure Twoslash examples actually compile and do not introduce dev server errors.
- Run docs validation commands sequentially, not in parallel. In particular, avoid running `check:content`, `generate:twoslash`, `nuxt prepare`, `nuxt build`, or other Nuxt content/Twoslash validation steps concurrently because the docs toolchain can hit SQLite/content cache locking and flaky failures.
- When docs UI or layout changes matter, use the browser agent to verify the rendered result.
- Analytics: Vercel Web Analytics counts page views; PostHog (`apps/docs/app/plugins/posthog.client.ts`) records events, autocapture, session replay and browser errors. PostHog is off unless `NUXT_PUBLIC_POSTHOG_PROJECT_TOKEN` and `NUXT_PUBLIC_POSTHOG_HOST` are set at build time; production values live in the Vercel project. Track a new interaction with `useNuxtApp().$posthog?.capture("event_name", { ... })`.

## Docs visuals

- Every docs page shows what it describes. This is a hard requirement, not a nice-to-have: people need to see the sheet, not only read about it.
- Put a visual in each page's intro, after the intro paragraph and before the first `## ` heading.
- Prefer real output: a `::workbook-preview{artifact=... sheet=...}` of a generated example. For a focused example, add a sheet to `packages/examples/showcase/docs-figures` that runs the same code as the page. Use `::sheet-figure`, `::flow-figure` or `::layer-figure` for a concept no workbook shows, and keep it true to the code.
- Put the output next to each main visual example, right after its code block.
- A page with nothing to draw (installation, a comparison table) opts out in its frontmatter with `visual: false` and a `visualReason: "..."` saying why. Keep this rare.
- `bun run --cwd apps/docs check:docs-visuals` enforces the intro visual and runs in CI.
- Check every preview in the browser, light and dark, desktop and 375px wide: nothing clipped or empty, and no horizontal page scroll.

## Examples

- `packages/core/test/fixtures/kitchen-sink` must reflect the current user-facing feature surface.
- Any new user-facing feature must be reflected in the kitchen-sink example unless there is a clear, documented reason not to.
- If a feature is intentionally omitted from kitchen sink, explain why in the PR or working notes.
- Prefer one focused kitchen-sink usage per feature rather than many redundant variations.

## Agent skill

- `packages/core/skills/typed-xlsx/` is the skill users install for their coding agents. Update it with any user-facing API change.
- Every ``ts block in it is compiled by `packages/core/test/skill-examples.test.ts`. Fence a deliberately partial snippet as ``ts nocheck.

## Changelog

- `/changelog` on the docs site is written by hand, one file per version in `apps/docs/content/changelog/<x-y-z>.md` (dots become dashes: `6-1-0.md`). `packages/core/CHANGELOG.md` stays as changesets writes it; the docs show it only for versions before 5.0.0, on `/changelog/earlier`.
- `bun run check:changelog` fails when the version in `packages/core/package.json` has no entry, or when an entry is malformed. It runs in PR CI and in the Release workflow before publish, so the release PR that changesets opens fails until its entry is added.
- Land the entry on main in its own `docs(changelog)` PR, before merging the release PR: copy the latest entry of the same type, write it from the changesets listed in the release PR, and run `bun run check:changelog`. Don't push it to the release PR: changesets rebuilds `changeset-release/main` whenever main changes, which drops the commit. The docs hide an entry until `packages/core/package.json` reaches its version, so it does not show before the release.
- Frontmatter: `title` ("typed-xlsx 6.1.0"), `description`, `version` (quoted), `date` (YYYY-MM-DD, the publish day), `type` (`major`, `minor` or `patch`, matching the version), `summary` (one plain sentence), `install` (`npm i typed-xlsx@6.1`, for major and minor), `migration` (the guide, for major).
- Body: one or two `::changelog-feature` blocks for the headline features of a major or minor release, each with a `#code` Twoslash block and a real workbook (`artifact` and `sheet` props, from `packages/examples/showcase/changelog-<name>/` or an existing artifact) or an `#output` block with real output. Then a `::changelog-group{kind="new|breaking|changed|fixes"}` per kind, with one `:::changelog-change` per changeset. Patch releases only need a `fixes` group.
- Every changeset of the release appears once. When one changeset covers several cases, split it into one item per case and say so in the group's `note`.
- Write plainly: what changed and what the reader does about it, from the changeset and the code. No slogans, no "X, not Y" contrasts, no bold lead-ins, no sentence fragments as punchlines. Nothing that is not in the release.
- MDC attributes that contain double quotes use single quotes: ``summary='`textOverflow: "truncate"` cuts text'``. A `\"` inside a double-quoted attribute breaks the block and shows raw text on the page.
- The Release workflow then puts "Release notes with examples: <link>" at the top of the GitHub release (`.github/scripts/link-release-notes.mjs`). The step does not fail the release; if it could not edit the release, run the script by hand with `GH_TOKEN` set. Try it with `DRY_RUN=1 PUBLISHED_PACKAGES='[{"name":"typed-xlsx","version":"6.0.0"}]' node .github/scripts/link-release-notes.mjs`.
