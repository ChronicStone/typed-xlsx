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
- `bun run --cwd apps/docs check:docs-visuals` enforces the intro visual and runs in CI. `apps/docs/scripts/docs-visuals-allowlist.json` lists pages not fixed yet; never add to it, and remove a page once it passes.
- Check every preview in the browser, light and dark, desktop and 375px wide: nothing clipped or empty, and no horizontal page scroll.

## Examples

- `packages/core/test/fixtures/kitchen-sink` must reflect the current user-facing feature surface.
- Any new user-facing feature must be reflected in the kitchen-sink example unless there is a clear, documented reason not to.
- If a feature is intentionally omitted from kitchen sink, explain why in the PR or working notes.
- Prefer one focused kitchen-sink usage per feature rather than many redundant variations.

## Agent skill

- `packages/core/skills/typed-xlsx/` is the skill users install for their coding agents. Update it with any user-facing API change.
- Every ``ts block in it is compiled by `packages/core/test/skill-examples.test.ts`. Fence a deliberately partial snippet as ``ts nocheck.
