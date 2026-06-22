> ⚠️ **This project is archived and no longer maintained.**
>
> Please go to **[linkii](https://github.com/reverie89/linkii)**  for the current, actively developed version.

---

# Missing Link

[![GitHub Release](https://img.shields.io/github/v/release/reverie89/missing-link?label=Download)](../../releases/latest)
[![License: GPL](https://img.shields.io/badge/license-%20%20GNU%20GPLv3%20-blue.svg)](LICENSE)
[![Node 22](https://img.shields.io/badge/Node-22-blue.svg)](https://nodejs.org)
[![Electron 40](https://img.shields.io/badge/Electron-40-blue.svg)](https://www.electronjs.org)

A desktop application for bulk checking websites for broken links, with screenshot capture and CSV export. Paste or import a CSV of URLs, check hundreds of links concurrently, and export a detailed CSV report with screenshots of broken pages. Also includes a site crawler to automatically discover and check all links on a website.

---

## Features

- Import URLs by pasting directly or importing CSV files via file picker
- Check hundreds of links concurrently (10 global, 2 per domain) with smart rate limiting
- Live progress bar with real-time results as each URL is checked
- Classify results: **OK** (2xx), **WARNING** (401/403/429 blocked), **BROKEN** (404/5xx/timeout/DNS)
- Auto-screenshot broken links using Electron's built-in Chromium — no extra download needed
- Export to CSV with detailed results including status code, response time, error category, and suggested action
- Site crawler to automatically discover and check all links on a website
- Filter and search results by URL or status
- Row selection with checkboxes for batch operations
- Persistent results — last session reloads on next launch

---

## UI Overview

```
┌──────────────────────────────────────────────────────────────────────┐
│  Missing Link                               [Export] [⚙]            │
├──────────────────────────────────────────────────────────────────────┤
│  [Check Website] [Check URLs]                                        │
│                                                                      │
│  Check Website Mode:                                                 │
│  [Enter domain to crawl (e.g. example.com)] [Start Crawl] [Clear]    │
│                                                                      │
│  Check URLs Mode:                                                    │
│  [Paste URLs here (one per line)] [Add]                              │
│  • https://example.com/page1                                         │
│  • https://example.com/page2                                         │
│  [Clear] [Check Links]                                               │
│                                                                      │
│  Progress: [████████████░░░░░░]  240/300  18 broken  4 warnings      │
├──────────────────────────────────────────────────────────────────────┤
│  Filter: [__________]  [All (300)] [Broken (18)] [Warnings (4)]      │
│  ┌──────────────────────────────────────────────────────────────────┐│
│  │ #  Crawled URL           Checked URL    Status   Time  Screenshot││
│  │ ✓  https://mysite.com    example.com/a  ✕ 404   120ms View      ││
│  │ ✓  https://mysite.com    example.com/b  ✕ 500   340ms View      ││
│  │ ✓  https://mysite.com    example.com/c  ✓ 200   89ms  —         ││
│  │ ✓  https://mysite.com    example.com/d  ⚠ 403   210ms —         ││
│  │ ✓  https://mysite.com    example.com/e  ✕ DNS   —     —         ││
│  │ ...  (virtualized — handles 10,000+ rows)                        ││
│  │ 300 shown of 300 total  18 broken  4 warnings  📁 Screenshots   ││
│  └─────────────────────────────────────────────────────────────────┘│
└─────────────────────────────────────────────────────────────────────┘
```

Results stream into the table live as each URL is checked.

---

## Quick Start

Pre-built binaries are published on the [Releases page](https://github.com/reverie89/missinglink/releases).

### Run from source

1. Prerequisites
   - Node.js 22+
   - npm
2. Clone and install
   ```bash
   git clone https://github.com/reverie89/missinglink.git
   cd missinglink
   npm ci
   ```
3. Start in development mode
   ```bash
   npm run dev
   ```

---

## How to Use

### Step 1: Add URLs

**Paste URLs** — Type or paste URLs into the text area (one per line or comma-separated), then click **Add**.

**Import CSV** — Click to open a file picker and select a `.csv` or `.txt` file. The app auto-detects the URL column by looking for headers named `url`, `link`, `href`, or `address` (case-insensitive). If no matching header is found, the first column is used.

### Step 2: Choose Mode

The app offers two modes:

**Check Website Mode**: Enter a domain name and the app will automatically discover and check all links on the website, including:
- Sitemap discovery from robots.txt and common sitemap paths
- Page crawling with intelligent link extraction
- Concurrent checking of discovered URLs
- Detection of broken links across the entire site

**Check URLs Mode** (default): Paste or import URLs to check specific links.

### Step 3: Check Links

1. Switch to `Check Website`
2. Enter a domain or URL (for example `example.com`)
3. Click `Start Crawl`
4. The crawler discovers pages/links and validates them (up to 2000 pages)

### Result categories

- `OK`: successful response
- `Redirect`: redirect that resolves to a working page
- `Broken`: not found/server/network/timeout/invalid URL
- `Warning`: blocked/protected endpoints (`401`, `403`, `429`)

### CSV export columns

- **S/N** — Sequential number for each result
- **Crawled URL** — The page where the broken link was found (crawl mode only)
- **Checked URL** — The actual link that was checked
- **Status Code** — HTTP status code received
- **Category** — Classification (OK, Warning, Broken)
- **Response Time (ms)** — Time taken to get a response
- **Error Details** — Specific error message
- **Suggested Action** — Recommended next steps
- **Target Element HTML** — HTML of the `<a>` element (when located)
- **Screenshot File** — Filename of the screenshot (if available)
- **Checked At** — Timestamp of when the check was performed

## Result status colors

| Color | Status | Meaning |
|---|---|---|
| Green | OK | 2xx response or redirect that resolves to 2xx |
| Yellow | WARNING | 401/403/429 — access blocked, may work for authenticated users |
| Red | BROKEN | 404/410, 5xx, timeout, DNS failure, redirect loop, invalid URL |

Use the filter bar to search by URL text, or use the filter buttons to view only Broken, Warning, or OK results.

Click any broken-link row with a "View" button to open the full-screen screenshot of that page.

### Step 4: Export

Click **Export** to save a CSV file. In the save dialog, choose a location. The CSV contains the columns listed under [CSV export columns](#csv-export-columns) below.

---

## CSV Format

The app accepts `.csv` and `.txt` files. URL detection is automatic.

**With a header row** (recommended):
```csv
url,anchor_text,page_found_on
https://example.com/page,Click here,https://mysite.com
https://broken.example.com/404,Another link,https://mysite.com
```

**Without a header row** — the first column is treated as URLs:
```csv
https://example.com/page
https://broken.example.com/404
```

Recognized URL column header names: `url`, `link`, `href`, `address` (case-insensitive). Additional columns are ignored.

---

## Development Setup

**Prerequisites**: Node.js 22+, Git

```bash
git clone https://github.com/your-org/missing-link.git
cd missing-link
npm install
npm run dev
```

This starts the electron-vite dev server with hot module reload. Changes to the renderer (React) hot-reload instantly. Changes to the main process require restarting the dev command.

### Running Tests

```bash
npm test              # vitest unit tests
npm run test:watch    # vitest in watch mode
npm run test:e2e      # Playwright end-to-end tests
npm run lint          # TypeScript type-check (tsc --noEmit)
```

---

## Building Locally

### Compile only (no installer)

```bash
npm run build
npm run package
```

Artifacts are written to `dist/`.

### Platform packaging commands

```bash
# Windows
npm run package:win

# macOS
npx electron-builder --mac --x64 --publish never
npx electron-builder --mac --arm64 --publish never

# Linux
npx electron-builder --linux --x64 --publish never
npx electron-builder --linux --arm64 --publish never
```

### GitHub release workflow

Pushing a tag matching `v*` (for example `v1.0.1`) triggers `.github/workflows/release.yml`, which:

1. Runs tests
2. Builds and packages for Windows/macOS/Linux (x64 + arm64 matrix)
3. Uploads artifacts and checksums
4. Creates a GitHub Release

## Development

### Scripts

```bash
npm run dev         # electron-vite dev
npm run build       # compile main/preload/renderer
npm run preview     # preview built app
npm run package     # build + electron-builder
npm run package:win # build + Windows package
npm run lint        # TypeScript type-check
npm test            # vitest run
npm run test:watch  # vitest watch
npm run test:e2e    # playwright
```

For first-time E2E setup, install Playwright browsers:

```bash
npx playwright install
```

### Stack

- Electron + electron-vite
- React 18 + TypeScript
- Zustand state store
- Bottleneck for request throttling
- Puppeteer Core for screenshot capture

### Project structure

```text
src/
  main/        Electron main process
    index.ts             app + window lifecycle
    ipc/handlers.ts      IPC handler registration + operation orchestration
    services/            linkChecker, siteCrawler, screenshotService,
                         exportService, httpShared (shared HTTP helpers)
    utils/               csvParser, browserProfiles
  preload/     Safe renderer API bridge (contextBridge)
  renderer/    React UI
    src/
      components/       TopBar, ReportTable, TableHeader, FilterBar,
                        ScreenshotModal, Toast, CopyActionButton,
                        OperationControls, TriStateCheckbox, ExternalLinkCell,
                        StatusBadge, ErrorBoundary
      hooks/            useLinkChecker, useExport, useRowGrouping,
                        useExpandedGroups, useDismissOnEscape
      store/            Zustand store (state + actions only)
      selectors/        derived store selectors (pure functions)
      utils/            format, results, errors, progress, clipboard, htmlUtils
      styles/global.css :root design tokens (colors, fonts, recipes)
  shared/      Types + IPC contract imported by all processes
    types.ts            ErrorCategory, LinkCheckResult, ProgressUpdate, StepUpdate
    ipc-channels.ts     IpcChannels — the channel-name contract
    urlValidator.ts     validateUrl / processUrls
```

### Code conventions

The codebase follows **KISS · DRY · SOLID · YAGNI**. The full ruleset — including
file-placement guidance, the shared-helper policy, design-token usage, and the
IPC contract — lives in [`CLAUDE.md`](CLAUDE.md). Read it before contributing.

Highlights:
- **Shared logic is never duplicated.** Cross-service HTTP helpers live in
  `main/services/httpShared.ts`; cross-component renderer helpers live in
  `renderer/src/utils/`; cross-process types/channels live in `shared/`.
- **Components present, hooks orchestrate, stores hold state, selectors derive.**
  No god-components; workflow logic lives in hooks, not in views.
- **Design tokens** (`var(--color-*)`, `var(--font-*)`) are defined once in
  `styles/global.css` and referenced everywhere — no hardcoded palette in
  component CSS.

## License

This project is licensed under the GNU General Public License v3.0 (`GPL-3.0-only`). See [LICENSE](LICENSE).
