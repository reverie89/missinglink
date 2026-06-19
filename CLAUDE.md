# CLAUDE.md — Missing Link

Guidance for AI coding agents (and human contributors) working in this repository.
Read this before making changes. **Keep it in sync with the codebase** — when you
add a convention, a shared module, or a new IPC channel, update this file.

---

## Project overview

**Missing Link** is an Electron desktop app for bulk-checking websites for broken
links, with screenshot capture and CSV export. Users paste URLs (or import a CSV),
the app checks hundreds of links concurrently with smart rate limiting, auto-captures
screenshots of broken pages using the bundled Chromium, and exports a CSV report.
A site-crawler mode discovers and checks every link on a website.

**Stack:** Electron 40 + electron-vite · React 18 + TypeScript · Zustand · Bottleneck
(rate limiting) · Puppeteer Core (screenshots, via the bundled Chromium) ·
`@tanstack/react-virtual` (virtualized results table) · Vitest + Playwright.

---

## Architecture

Three-process Electron app with a shared contract layer:

```
src/
  main/        Node process: window lifecycle, IPC handlers, services
    index.ts         app + window lifecycle, registers IPC handlers
    ipc/handlers.ts  ipcMain handler registration (orchestration)
    services/        linkChecker, siteCrawler, screenshotService, exportService
    utils/           csvParser, browserProfiles  (NOT urlValidator — use @shared)
  preload/     contextBridge — exposes a typed `electronAPI` to the renderer
  renderer/    React UI (the only process with DOM access)
    src/
      components/    presentational + small containers
      hooks/         useLinkChecker, useExport, useRowGrouping, …
      store/         Zustand store (state + actions ONLY)
      selectors/     derived store selectors (pure functions)
      utils/         pure helpers: format, results, errors, progress, clipboard
      styles/        global.css with :root design tokens
  shared/      Types + IPC contract imported by ALL processes
    types.ts         ErrorCategory, LinkCheckResult, ProgressUpdate, StepUpdate
    ipc-channels.ts  IpcChannels — the channel-name contract
    urlValidator.ts  validateUrl / processUrls
```

**The `shared/` layer is the source of truth for anything used by more than one
process** (types, IPC channel names, URL validation). Cross-cutting helpers that are
used by multiple files within the same process live in that process's `utils/`
(renderer) or `services/` (main), not duplicated into each caller.

### IPC contract

- Channel names are declared once in `src/shared/ipc-channels.ts` as `IpcChannels`.
- `src/preload/index.ts` exposes a typed `window.electronAPI` via `contextBridge`.
- Main handlers register with `ipcMain.handle(IpcChannels.X, …)` inside
  `registerIpcHandlers(win)` in `src/main/ipc/handlers.ts`.
- **Never expose raw `ipcRenderer` to the renderer.** Always go through `contextBridge`.
- When adding a channel: add it to `IpcChannels`, expose it in preload, register a
  handler, and update the `ElectronAPI` type in both `preload/index.ts` and
  `renderer/src/electron.d.ts` (kept in sync manually).

### Path aliases (configured in `electron.vite.config.ts`, `tsconfig.*`, `vitest.config.ts`)

- `@shared/*` → `src/shared/*` (available everywhere)
- `@renderer/*` → `src/renderer/src/*` (renderer only)

Prefer these aliases over long relative paths like `../../../shared/types`.

---

## Commands

```bash
npm run dev          # electron-vite dev (HMR for renderer; restart for main/preload)
npm run build        # compile main/preload/renderer to out/
npm run package      # build + electron-builder
npm run package:win  # build + Windows package
npm test             # vitest unit tests
npm run test:watch   # vitest watch mode
npm run test:e2e     # playwright (run `npx playwright install` first)
npm run lint         # tsc --noEmit (type-check only — there is no ESLint configured)
```

**Node 22+ required.** The `lint` script is a type-check, not a linter — there is no
ESLint/Prettier configured at project level, so discipline around the conventions
below matters more than usual.

---

## Planning requirements

Before writing any non-trivial code, produce a plan and review it. This applies to
features, refactors, and bug fixes that touch more than a couple of files or anything
user-facing.

### Plans must include UX mockups

- Every user-facing change ships with a **mockup** as part of the plan — ASCII layout,
  annotated screenshot, or component sketch. Show the layout, key controls, and the
  relevant states (default / empty / loading / error / disabled).
- Show how the new UI fits existing screens — don't design a screen in isolation.
- Mockups are part of the plan, not an afterthought. The implementation must match the
  approved mockup. If the design shifts during implementation, update the mockup too so
  the plan stays the source of truth.

### Validate the plan before implementing

Pressure-test every plan against the user's intent before writing code. Flag — don't
silently fix — anything that falls short, and surface trade-offs explicitly:

- **Best practices** — does it follow the conventions in this file (the IPC contract,
  the `shared/` layer, store/selectors/utils split, design tokens)?
- **Soundness** — is the approach correct? Are edge cases handled (empty input,
  concurrent checks, network failure, abort mid-flight)? Are types honest, with no
  `any` papering over gaps?
- **Robustness** — failure modes are handled, not swallowed: missing bundled Chromium,
  malformed CSV, a screenshot that hangs, a check cancelled mid-flight. Each degrades
  gracefully.
- **Security** — respects the Electron stance in §Security (Electron): no new
  `nodeIntegration`, no `unsafe-eval`, no raw `ipcRenderer`, and no user input reaching
  `shell` / `exec` / DOM sinks without validation.

---

## Coding principles

Apply **KISS · DRY · SOLID · YAGNI** in that priority order. When principles conflict,
simpler wins (KISS) unless it forces duplication (DRY) or breaks a single
responsibility (SOLID).

### DRY — Don't Repeat Yourself

- **Never copy-paste logic across `linkChecker.ts` and `siteCrawler.ts`.** Shared HTTP
  helpers (`buildErrorDetails`, `extractDomain`, `delay`, the per-domain limiter
  factory, the status→category classifier) live in `src/main/services/httpShared.ts`.
- **Never duplicate `urlValidator`** — there is one copy in `src/shared/`. Main and
  renderer both import it. Do not create a second copy in `src/main/utils/`.
- **Pure helpers go in `renderer/src/utils/`, not inline.** Before writing `new Date(x)
  .toLocaleString()`, `getResultKey`, an error-message extractor, or a clipboard call,
  check `utils/format.ts`, `utils/results.ts`, `utils/errors.ts`, `utils/clipboard.ts`
  first. Add a new util rather than a third inline copy.
- **Never bulk-destructure `useAppStore()`** (`const { a, b, c } = useAppStore()`).
  This subscribes the component to *every* store change. Use per-field selectors:
  `const a = useAppStore(s => s.a)`.
- **Selectors and reducers are pure functions** and live in `renderer/src/selectors/`
  and `renderer/src/utils/results.ts` respectively — not inside the store file.

### SOLID — Single Responsibility per file

- **Services (`main/services/`) do I/O and domain logic, never UI.** They take options
  objects with callbacks (`onProgress`, `onResult`, `onStepUpdate`) and a shared
  `AbortSignal`.
- **The store holds state + actions only.** Derived data lives in `selectors/`; pure
  reducers live in `utils/results.ts`.
- **Components are presentational.** Workflow orchestration (starting checks, IPC
  subscriptions, pause/resume/cancel) belongs in `hooks/`, not in a component.
- **Hooks own behavior, components own rendering.** If a component has a long
  `handleStart…` function or wires up several IPC subscriptions, extract a hook.
- **God-components get split.** If a file exceeds ~300 lines or owns more than one
  distinct concern (filter bar + virtualized table + row rendering + footer), split it
  into sub-components and behavior hooks. See `ReportTable.tsx`'s split into
  `TableHeader`, `FilterBar`, `useRowGrouping`, `useExpandedGroups`.

### KISS — Keep It Simple

- **Small named functions over long inline blocks.** A 200-line function is a smell;
  extract named steps until each reads as one idea.
- **Named constants over magic numbers.** `SCREENSHOT_TIMEOUT_MS`, `HIGHLIGHT_BORDER`,
  `MAX_CRAWL_PAGES` — not bare `15000`, `0xef4444ff`, `2000`. Put them at the top of
  the file (or in a shared config if used cross-file).
- **One source of truth for config.** If a value (e.g. the 15 000 ms screenshot timeout,
  or the 1280×800 window size) is used in two files, it is a shared constant — not two
  copies.
- **CSS custom properties for design tokens.** Colors, fonts, spacing live as
  `--color-*`, `--font-*`, `--btn-*` in `styles/global.css` `:root`. Reference them via
  `var(--…)` in CSS modules — never hardcode `#3b82f6` a dozen times.
- **Avoid `!important`.** If you need it to override a hover/state rule, the class
  specificity ordering is wrong — fix the ordering, don't fight it.

### YAGNI — You Aren't Gonna Need It

- **Delete unused code.** Dead exports, unreferenced IPC channels, no-op functions, and
  unused type fields accumulate. Before keeping a function "in case," grep for callers;
  if there are none, delete it (git remembers).
- **No speculative abstraction.** Don't add a generic interface, factory, or config
  layer for one caller. `Omit<T, never>` is a no-op type — just use `T`.
- **Keep the IPC channel list honest.** Every entry in `IpcChannels` must have a
  handler and (if renderer-facing) a preload surface. Remove channels that have neither.
- **Don't keep "legacy/compat" shims.** If a function is commented as backward-
  compatible but has no caller, delete it.

---

## Conventions

### Naming
- **Files**: `camelCase.ts` for modules (`httpShared.ts`, `useRowGrouping.ts`),
  `PascalCase.tsx` for React components (`TriStateCheckbox.tsx`).
- **Hooks**: `use*` and live in `hooks/`.
- **Selectors**: `select*` exported from `selectors/`.
- **Constants**: `UPPER_SNAKE_CASE` at module top.
- **CSS modules**: one `.module.css` per component, class names `camelCase`.

### File placement
| What | Where |
|---|---|
| Used by ≥2 processes (types, IPC channels, validation) | `src/shared/` |
| Main-process domain logic / I/O | `src/main/services/` |
| Main-process pure helpers | `src/main/services/httpShared.ts` (shared across services) |
| Renderer pure helpers | `src/renderer/src/utils/` |
| Renderer derived state | `src/renderer/src/selectors/` |
| React behavior | `src/renderer/src/hooks/` |
| React UI | `src/renderer/src/components/` |

### Design system (consistent by default)
- **Design tokens are the single source of truth.** Colors and fonts live as CSS custom
  properties in `styles/global.css` `:root` (`--color-*` for bg / text / border /
  accent / status / selected; `--font-*` for sans/mono). Always reference them via
  `var(--…)` — never hardcode `#3b82f6` or a font stack inline.
- **Tokenize any repeated value.** If spacing, radii, shadows, z-indexes, or a button
  recipe are needed in more than one place, add a token family (`--space-*`,
  `--radius-*`, `--btn-*`, …) to `:root` rather than copy-pasting magic numbers. Grow
  the system intentionally — a new token family is welcome; a third inline copy of the
  same value is not.
- **Build from a small set of recipes, not one-off styling.** Shared primitives (the
  `.btn` base class, input/select recipes, status colors) are defined once. Reuse them
  instead of re-declaring the recipe per component. A new component should look like the
  rest of the app, not invent its own button or panel style.
- **Consistent spacing, typography, and radii.** Use the token scale for all sizes so
  alignment and density stay uniform across screens. Don't eyeball margins — pick the
  nearest token rather than an arbitrary `7px`.
- **Semantic, not presentational, token names where it carries meaning.** Prefer tokens
  that describe role (`--color-broken`, `--color-ok`, `--color-border`) over raw hues,
  so themes stay coherent.
- **One `.module.css` per component.** Class names `camelCase`. Shared recipes use the
  base class + tokens rather than re-declaring the recipe 6 times.
- **No `!important`.** If you need it to override a hover/state rule, the class
  specificity ordering is wrong — fix the ordering, don't fight it. (Same note under
  §KISS applies.)
- **Stay on the rails.** When adding UI, audit existing components first and reuse
  their tokens, classes, and patterns. Inventing a divergent look is a smell — if the
  existing system doesn't fit, extend the system in `global.css`, don't fork it.

### TypeScript
- `strict: true` in all tsconfigs. No `any` without a comment.
- Keep `ElectronAPI` in `preload/index.ts` and `renderer/src/electron.d.ts` in sync.
- `lint` = `tsc --noEmit`. Run it after non-trivial changes.

### Security (Electron)
- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: false` (sandbox off so
  preload can use Node for IPC). Do not relax these.
- CSP is set via a `<meta>` tag in `renderer/index.html`. Don't add `unsafe-eval` or
  loosen it without reason.
- Renderer never touches Node APIs directly — always through `window.electronAPI`.

---

## Secrets hygiene

`.claude/settings.json` may contain environment configuration. **Never commit live API
tokens.** If you find a plaintext secret in a tracked file, surface it to the user (do
not commit a rotation yourself) and ensure the file pattern is in `.gitignore`.
