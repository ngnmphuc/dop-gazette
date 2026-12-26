---
description: Core architecture, data-branch separation, service worker cache-busting, test gates, and encoding rules for The DoP Gazette (ngnmphuc/dop-gazette).
---

# The DoP Gazette — Workspace Rules

## 1. Frontend Architecture (Zero Runtime Dependencies)
- Pure static site: vanilla HTML (`index.html`), CSS (`css/app.css`), and native ES Modules in `js/`.
- **Zero runtime dependencies**: do NOT introduce frameworks, bundlers, or CSS toolchains (no React, Vite, Tailwind, Webpack, etc.).
- Dark-only UI. Never expose admin/diagnostic controls on the public site — admin tools must only be enabled via `?admin=1`.

## 2. ES Module Conventions, Cache Busting & Service Worker (`sw.js`)
- Every file in `js/` must use lowercase letters only (`[a-z]+.js`) so `scripts/publish.sh` can stamp `?v=<commit>` on `from "./<name>.js"` and `import("./<name>.js")`.
- Use single-line imports (`import { a, b } from "./x.js";`) and the list export form (`export { a, b };`) — enforced by `tests/check-js.mjs`.
- Every module in `js/` must be reachable from `js/main.js` and listed in `MODULES` in `sw.js`.
- Keep `SHELL_FILES` and `MODULES` in `sw.js` and entry tags in `index.html` (`css/app.css`, `js/main.js`) compatible with `?v=<commit>` cache busting.
- In `.github/workflows/*.yml`, avoid unquoted scalar values containing `: ` or ` #` (checked by `tests/check-js.mjs`).

## 3. Branch Separation (`main` vs `data`)
- `main` holds source code, static config (`config/`), and curated static data (`data/award-season.json`, `data/event-times.json`, `data/sources.json`, `data/techniques.json`, `data/watchlist.json`).
- Auto-generated JSON (`data/releases.json`, `data/festivals.json`, `data/home-video.json`, `data/home-video-cache.json`, `data/film-metadata.json`, `data/books.json`, `data/dop-profiles.json`, `data/dop-words.json`, `data/live.json`, `data/feed/*`, `data/film/*`, etc.) lives exclusively on the orphan `data` branch, updated via `scripts/save-data-files.sh` and published via `scripts/start-gather.sh` / `scripts/publish.sh`.
- **Never commit temporary or generated `data/*.json` files to `main`.**

## 4. Mandatory Verification Gates
Before considering any code change complete:
1. Run static & module graph checks:
   - `node tests/check-js.mjs`
   - `node tests/check-module-graph.mjs`
2. Run all relevant unit/regression tests (e.g. `node tests/test-home-video.mjs`, `node tests/test-releases.mjs`, `node tests/test-classify.mjs`, etc.).
3. Run the browser smoke test: `node tests/smoke.cjs <site dir>` — verifying navigation bar integrity, outbound link count & domain whitelist, color contrast `>= 4.5:1`, `0` horizontal overflow at `360 / 375 / 390 / 768 / 1280 / 1440px`, `0` console errors, and no `undefined` / `NaN` rendered in the UI.

## 5. File Encoding & Line Endings (Windows Compatibility)
- Always write files in **UTF-8 without BOM**.
- Always preserve **LF (`\n`)** line endings across the repository.
