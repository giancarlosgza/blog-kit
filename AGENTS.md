# General rules

## Git

- Work on a branch and open a PR against `main`. Only release version bumps are pushed straight to `main`.
- Keep commits focused and grouped by concern (`feat:`, `fix:`, `refactor:`, `test:`, `ci:`, `docs:`, `chore:`), with the package as the scope: `feat(blog-admin-layer): …`.
- Each commit message is one conventional subject line with no body. Explanations go in the PR description.
- No AI attribution anywhere: no `Co-Authored-By` trailers, no "Generated with" footers, no links to assistant threads.
- Keep a branch current with `git merge origin/main`. Never rebase a pushed branch, never force-push.
- Regenerate `pnpm-lock.yaml` with pnpm instead of hand-merging it.

## Issues and pull requests

- Give every issue its labels and, when one fits, a milestone. Use the ones the repo already has.
- When a PR resolves an issue, its description starts with `Closes #{issue}`, and it copies the issue's labels and milestone.
- A PR without an issue gets its own labels and milestone the same way.
- Set the assignee.

## Checks

- Before asking for review, `pnpm lint`, `pnpm test` and `pnpm typecheck` pass locally, and all CI checks pass.
- Run `pnpm test:rules` too when the Firestore or Storage rules change.
- A PR that changes UI includes screenshots with seeded data: light and dark mode, plus phone width where the layout changes.

## Code

- Comments: few, one line each. A comment says only what the code can't: a rule or role limit, a race, a browser, platform or server quirk, a security reason, a test workaround. Don't write:
  - file-header descriptions;
  - trailing comments on fields, props or parameters (`role: string // tenant role`);
  - comments that restate the next line;
  - template notes about layout;
  - comments that explain what a function, variable or class does when its name and body already say it.

  Short template section labels (`<!-- Loading -->`, `<!-- Toolbar -->`) stay, and so does one-line JSDoc on exported functions, endpoints, composables, utils and shared helpers.
- Vue components and composables keep the section markers they need: `/** Interfaces */`, `/** Head */`, `/** Props */`, `/** Emit */`, `/** Model */`, `/** Constants */`, `/** Data */`, `/** Composables */`, `/** Computed */`, `/** Watch */`, `/** Lifecycle */`, `/** Methods */`.
- `.env.example` only has group-header comments (`# Firebase`, `# Public API`).
- Never open, search or load a `.env` file, not even to run a test. Only `.env.example` can be read.
- Use pnpm. Pin new dependencies to exact versions, except peer dependencies, which keep a range.
- Log caught errors with `console.log('Context:', error)`, never `console.error`. Logs never contain personal data. Redact secrets and tokens in URLs.
- Throw typed errors for expected failures.
- Return API data through explicit mappers that copy named fields. Never spread a database document.
- Keep pure rules (validation, parsing, search) separate from the framework, with unit tests.
- Develop and test against the Firebase emulators with seeded data, never production.

## Frontend

- Check every screen in light mode, dark mode and phone width.
- Follow the closest existing page or component, and reuse its components and composables before inventing a new pattern.
- Before building a new screen, use the Mobbin MCP to gather screen patterns, layouts and designs for inspiration.
- Use the `/colorffy` skill for component and SCSS references, patterns and recipes. If it isn't installed, run `npx skills add giancarlosgza/colorffy-workspace --skill colorffy`.
- Use the design system's components and utilities first. Write custom CSS only when they can't do the job.
- Custom CSS reads design tokens. Any other value goes in a named private custom property, never inline.
- Nest child classes inside their parent class (`.card-x { & .card-x-title { … } }`), with their states and `@container` rules.
- Use modern selectors: `:is()` to group, `:where()` to group without adding specificity, and `:has()` to style a parent by its content instead of adding a class with JavaScript.
- When a change removes or renames a CSS class or a label, delete the old one in the same change.
- Pages only wire things together. Feature logic goes in its own composable.
- Prefer computed values over watchers. `useState` is only for state shared across features.
- Icon-only controls need an `aria-label`, and dialogs need an accessible title.
- Pages of the public blog keep Lighthouse mobile performance at 90 or higher.

## Project

Reusable Firebase blog, published as npm packages. The README has the package list, layout, commands and release steps.

Stack: Nuxt 4 SSR, Vue 3 `<script setup>`, TypeScript, Firebase (Auth, Firestore, Storage), `@colorffy/ui` and `@colorffy/css`.

### Packages

- Other sites install these packages, so treat components, composables, config keys, tokens and exports as public API.
- Keep the layers brand-neutral. Names, colors, prompts and links come from `app.config.ts`, never from the code.
- Default tokens go in `:where(:root)` so a site can override them. Use `:root` only to replace a value Colorffy already sets.
- Inside a layer, import with its alias (`#admin/`, `#blog/`, `#blog-site/`), never `~/` or `@/`, which point at the site that installs it.
- Models and helpers that more than one package needs live in `blog-core`.
- All packages share one version. Bump them together, in a release commit only.
- When a site has to change something to upgrade, add it under "Upgrading a site" in the README.
- A change to the Firestore data updates `docs/schema.md`, and the rules and indexes in `blog-firebase` when needed.

### Admin layer

- Every page sets `definePageMeta`, `useSeoMeta` and a canonical link, with absolute URLs from `useAdminSiteUrl()`.
- Protected pages use the `auth` middleware, plus `roles: ['admin']` when editors can't open them.
- Every server API route checks the caller: `requireAdmin`, `requireStaff`, or `requireWorkflowCaller` for the post workflow.
- AI calls go through `useGeminiPrompt`, never straight to `/api/ai/generate`.

### Blog layers

- Every visible text is a label in `packages/blog-layer/shared/utils/blog-labels.ts`, written in English and Spanish together.
- Build links with `useBlogPath()`, since a site can mount the blog under any `basePath`, and absolute URLs with `useSiteUrl()`.
- Post HTML goes through the `blog-core` sanitizer before it is rendered.
