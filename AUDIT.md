# Audit — 5 Dec 2026

Baseline (before this round): `build-indexes` ok · `test-data` ok (2 warnings) · `check-js` 0 failures · `publish` (build) ok · `smoke` all passed · `test-pipeline` 11/11 · `test-live` all passed.

Only findings backed by code or a test run are listed. "Already in place" lists what the brief asks for that exists and works, so it is kept, not rebuilt.

## Bugs

| Sev. | Finding | Evidence |
|---|---|---|
| High | The gatherer treats every HTTP failure alike: `get()` throws `"HTTP " + status`; a 429 (rate limited) counts like a 404, `Retry-After` is ignored, and the cooldown (`skipFeed`) starts only after 4 failures of any kind. | `scripts/gather.mjs` `get()`, `feedFail()`, `skipFeed()` |
| Medium | Shared links carry no preview: every story is a `#read-<id>` hash, so link previews show the home page; `sitemap.xml` lists one URL. | `sitemap.xml`; no per-story HTML in `scripts/publish.sh` |

## Architecture / UX weaknesses

| Sev. | Finding | Evidence |
|---|---|---|
| High | Every visit downloads `festivals.json` (1.3 MB) and `film/latest.json` at start, before Home needs them. | `js/state.js` `loadAll()` calls `loadFest()` and `loadFilm()` |
| Medium | `build-indexes.mjs` rebuilds every month and id-map shard each run; no incremental mode. | `scripts/build-indexes.mjs` (no flags) |
| Medium | Videos is a full-screen vertical feed (TikTok style) for 16:9 interviews and breakdowns. | `js/media.js` `renderReels`, `#v-reels` |
| Medium | Search has no suggestions, history or URL state; filters are lost on reload or share. | `js/search.js` |
| Medium | Gear and topic labels are plain text, not links to a hub. | `metaHTML` in `js/feed.js` |
| Low | Saved has no search, tags or notes; backup exports JSON only. | `js/main.js` backup code |
| Low | Source health keeps `fails`, `lastErr`, `lastOk` but no error type or recent-story count, and the Sources page does not show it to readers. | `state.feeds` in `data/feed/state.json`, `js/sources.js` |
| Low | Film camera and lens details come only from the Wikipedia article text: 53 of 976 films. | `filmInfo[*].kit` in `data/festivals.json` |

## Checked, not a bug

- The `test-data` warning "same title from the same source" (`fd8ef714602`, `fe253b4b52c`, `f8c4f6fb219`, “🔴 Live: Pro Colorist AMA”, Cullen Kelly) is three different YouTube live streams (different video ids, 10 Oct, 24 Oct, 3 Dec) with the same title, not a duplicate.
- Canonical URLs (tracking parameters removed, Google News links resolved to the publisher's link) were already in place: `canonUrl`/`cleanUrl` in `scripts/lib/util.mjs`; story ids are unchanged.
- `index.html` has 11 `<h1>`, but only `#v-home` is not `hidden`, and its `<h1>` is the only one in a visible section; every other view is `hidden` + `inert`. The smoke test checks one visible `<h1>` per route.
- The audio player starts `hidden`; owner tools are in `<template>`; `#errWrap` is empty until an error.

## Already in place (kept)

`mediaSession` with seek ±15/30 s and resume by episode (`js/media.js`); lazy-image normalisation (`data-src`, `data-lazy-src`, `srcset`) and a "no text / bot wall" check before the reader shows a fallback card (`js/reader.js`); DOMPurify plus allowlist; translation cache; RSS `feed.xml`; JSON-LD in `index.html`; accent-insensitive search; Follow; Export/Import backup.

## Fixed in this round

| Phase | What changed |
|---|---|
| 1 | Videos: 16:9 grid + Theater view, channel-group chips. Share pages `s/<id>.html`, `dop/<slug>.html`, `film/<slug>.html` (canonical, Open Graph, JSON-LD, redirect to the #hash); `sitemap.xml` lists them; 15 newest stories as plain links in `index.html`; `rss-interviews.xml`, `rss-podcasts.xml`, `rss-gear.xml`. Design tokens, reduced motion. |
| 2 | Home in six blocks without repeats; Search with suggestions, history, quick chips, Advanced filters, state in the address, highlighting, `/` key; Gear & craft hubs (`#topic-…`); DoP page tabs and archive stats; festival date labels (Officially confirmed / Reported / Estimated); Sources › Pipeline health; Saved search, notes, tags, Markdown export. |
| 3 | Gatherer: typed errors (network, timeout, http_429, http_403, http_404, http_5xx, invalid_feed, parse_error), one retry with backoff, Retry-After honoured, per-domain spacing and cooldown, circuit breaker (30 min × 2^n, ≤ 24 h), health fields (lastSuccessAt, lastAttemptAt, lastError, errorType, consecutiveFailures, recentStories, status, cooldownUntil). `config/filter-rules.json` (tier 1/2 terms with weights, headline penalties, rule version) and `config/overrides.json` (type, tags, DoPs, hidden; by id or URL; applied by the gatherer and build-indexes). Story clusters (`cl`, 72 h) and "Related coverage (N)" in the reader. Reader: A−/A+, Light/Sepia/Dark, progress bar, J/K/S/Esc, editorial brief on the fallback card. Podcast player links the episode's page when the audio cannot play. Film gear: Wikidata "uses" (P2283) when the item is camera/lens/film gear, and gear named in cinematography press headlines about the film, each linked to its story. |
| 4 | `build-indexes.mjs` incremental by default (months whose day files changed; `--full` for everything), checked equal to a full rebuild (`tests/test-indexes.mjs`). `festivals.json` loads only on the pages that need it, otherwise 2.5 s after the first stories; DoP statistics load on demand. Images carry width and height, the lead image loads first; skeleton while Home loads; focus rings on every control. Smoke test at 360, 390, 768 and 1280 px and with the keyboard. |

## Post-upgrade audit (5 Dec 2026, from the live site)

| Sev. | Finding | Evidence | Fixed by |
|---|---|---|---|
| High | Static snapshot and RSS listed stories in collection order: a story published 2 Dec stood first above 4 Dec stories. | `latest.json` is ordered by `at`; `build-static.mjs`, `build-rss.mjs` kept that order | Effective time (publication capped at collection) everywhere; snapshot and RSS sorted by it; smoke checks the order |
| High | Republisher copies ("Hollywood Reporter on MSN", "Yahoo Tech", "MSN") listed beside the originals. | 11 stories from msn.com / yahoo.com in `latest.json` | `syndication` in `config/gather.json`: not gathered, hidden on the site, out of Search, snapshot, RSS, clusters; `tests/test-cluster.mjs` |
| Medium | Same event, different headline wording not grouped ("Jörgen Persson Dead: …" / "… Dies at 90"). | quote rule failed on "‘Pelle the Conqueror,’" (trailing comma) and on headlines quoting 3 titles | Quote cleanup, event synonyms, name + event links, Jaccard; best-tier representative; "Also covered by (N)" |
| Medium | Social prompt ("What's your north star film?") and machine-translated local obituaries could lead Home. | `topPicks` and the latest list did not look at quality | Penalty in `config/filter-rules.json`; `isLowQ` keeps them out of Lead, Trending, Craft and the "All" list |
| Medium | Static `index.html` held 11 `<h1>`, empty tables (0 rows) and a "Retry" button in the HTML. | `grep -c "<h1" index.html` | One `<h1>`; other titles are `h2[data-h1]` promoted at runtime; empty tables and Retry text hidden until used |
| Low | Gather log was a separate page beside Pipeline health; Archive repeated "use Search" under the Search/Browse tabs. | `#v-log`, `#archive` | Log inside Pipeline health (owner), `#log`/`#gather-log` redirect; line removed |
| Low | Only feed.xml in the footer; the topic feeds were not discoverable. | footer | rss.xml + three topic feeds in the footer and `<head>` |

Checked and in place: `?v=<commit>` stamping covers every import inside `js/*.js` (smoke now verifies it), the service worker's precache list matches the build (verified), share pages `s/`, `dop/`, `film/` and `sitemap.xml` are generated on every publish.

## Redesign audit — Phase 0 (5 Dec 2026, branch `redesign` from `838fc4a`)

Baseline: the full gate passed on `838fc4a` (build-indexes full/incremental, test-data, check-js, build, smoke "all passed", test-pipeline, test-live, test-overrides, test-indexes, test-cluster). The live site (github.io) cannot be reached from the build sandbox, so the browser checks below ran in Chromium (Playwright) on a local build of the same commit with the current `data` branch (7 archive days, 29 Nov – 5 Dec 2026). Without JavaScript the page shows only the static snapshot: that is by design, not a production failure.

New tools: `tests/perf.cjs` (FCP, LCP, CLS, long tasks, requests, screenshots per route at 390/1280 px) and `tests/a11y.cjs` (axe-core 4.10, WCAG 2.0–2.2 A/AA, light and dark).

Baseline figures (Home, local server): 390 px FCP 140 ms, LCP 488 ms, **CLS 0.00**, long tasks 338 ms, 21 requests, 1.5 MB; 1280 px FCP 64 ms, LCP 404 ms, **CLS 0.65**, long tasks 282 ms. axe: 20 serious/critical findings over 12 routes × 2 colour schemes.

| Sev. | Type | Finding | Root cause | Files | Proposed fix |
|---|---|---|---|---|---|
| High | Bug | Home layout shift 0.65 on desktop | The static snapshot is visible while scripts run; the Trending block is inserted above it when data arrives and pushes it down | `index.html`, `js/feed.js`, `css/app.css` | Snapshot only for no-JS readers and crawlers; reserve the lead area while loading |
| High | Bug (a11y) | `aria-pressed="null"` on podcast play buttons (critical, 32 nodes) | `epHTML` writes the expression `play&&pl.x&&…`, which is `null` when nothing plays | `js/media.js` | Always a boolean |
| High | Bug (a11y) | Dark mode: white on the dark-mode accent (ticker label, active chips) fails 4.5:1 | Same `--onbrand` in both schemes | `css/app.css` | Dark `--onbrand` near-black |
| Medium | Bug (a11y) | Touch targets under 24 px (type label, DoP names in meta lines) | Inline 12 px links with no padding | `css/app.css` | Minimum 24 px hit area |
| Medium | Bug (a11y) | Chip counters `.n` at 0.7 opacity fail contrast on the active chip | Opacity on coloured background | `css/app.css` | Full-opacity counters |
| Medium | Data honesty | "Labels inferred with low confidence (NN/100)" shows an invented-looking percentage | `cf` score printed in Search | `js/search.js` | Show the reason (what matched), not a number |
| Medium | SEO | 1,220 story share pages in `sitemap.xml` are thin (redirect + one line); DoP and film pages carry no content | Built only as share previews | `scripts/build-static.mjs` | Story pages `noindex` and out of the sitemap; prerender DoP, film, technique and equipment pages with real content |
| Medium | IA | No People, Films, Techniques or Equipment sections; Videos and Podcasts are separate tabs; Saved is a flat list | Product grew as a news feed | `js/router.js`, `index.html` | New navigation and pages (Phases 2–4) |
| Medium | UX | No light/dark switch (system preference only) | Not built | `css/app.css`, `js/main.js` | Light / Dark / System control |
| Medium | Search | No grouping by entity, no synonyms, no spelling tolerance, no related searches | Story-only index | `js/search.js` | Grouped results, synonym and alias expansion, "Did you mean" (Phase 4) |
| Low | Data | Source table shows Working / Error / Resting only | Two-state health | `js/sources.js` | Active / Healthy / Temporarily failing / Blocked / Pending approval / Inactive |
| Low | Workflow | Corrections need a hand edit of `config/overrides.json` | No issue route | `.github/workflows`, `scripts/` | Owner-only issue workflow ("Fix story: …") like the watchlist one |
| Info | Limit | Archive holds 7 days; film gear for 68/992 films; no verified portraits or biographies in the data | Young archive; Wikipedia/Wikidata coverage | — | Profiles show only sourced facts; gaps are stated on the page |

## Redesign — result (5 Dec 2026, branch `redesign`, commits `71894f8`…)

All findings above are fixed on `redesign` except the "Info" limits. Same local build, same data, same tools:

| Home | FCP | LCP | CLS | Long tasks | Size |
|---|---|---|---|---|---|
| 390 px before → after | 140 → 76 ms | 488 → 316 ms | 0.00 → 0.00 | 338 → 240 ms | 1501 → 1408 kB |
| 1280 px before → after | 64 → 64 ms | 404 → 280 ms | **0.65 → 0.02** | 282 → 201 ms | — |

axe-core (12 routes × light/dark): 20 serious/critical → **0**; now a CI step (`tests/a11y.cjs`). Static pages: 520 DoP, 307 film, 20 technique, 48 equipment; `sitemap.xml` 678 URLs (thin pages and the 1,219 story share pages are `noindex` and left out); 0 broken internal links (smoke).

Not done, and why:
- Portraits, biographies, nationalities, guild memberships: no verified source in the data; not invented.
- Equipment specifications: no licensed source; pages link to the maker.
- Synonyms feed "Related searches" only; they do not widen matching (avoids false hits).
- Playlists: collections and history only; no ordered queue.
- No sync between devices (local storage + backup file only).
- Highlights are not covered by the smoke test; the live site was not tested (sandbox cannot reach github.io).
