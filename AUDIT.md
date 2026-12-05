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

## Repair — 5 Dec 2026 (after the cleanup commit `cd2aed8`)

| Sev. | Finding (live, mobile) | Root cause | Fix |
|---|---|---|---|
| P0 | Trending Films, Festivals & Awards, drawn thumbnails, "Also covered by", the (i) rule and Podcasts lost their styling (numbered lists, glued labels, default blue links, rule shown in capitals) | The cleanup removed the footer link rules with a line regex that also cut the tail of `@media (min-width:760px){.fl-links{…}}`, leaving the block open: every rule after it stopped applying | Rule restored; smoke now checks brace balance, that late rules are top-level, list markers, link colours and label spacing at 390 and 1280 px |
| P0 | "41 undefined" on Videos | `plural(n,"video")` without a plural form | `plural` adds "s" when no plural is given; smoke fails on "undefined"/"NaN" on ten routes |
| P0 | Trending rule visible by default | CSS-only hiding (see above) | Hidden by the `hidden` attribute, toggled by the (i) button (aria-expanded), Esc closes |
| P1 | Grey YouTube placeholder (120×90) in Videos | YouTube answers a missing thumbnail with a placeholder, not an error | Load handler: large variants fall back to hqdefault, otherwise the drawn title card; smoke serves the placeholder and checks it is replaced |
| P1 | Podcast titles squeezed on phones | Action in a third column | Under 640 px the action sits under the text |
| P0 | Politics, celebrity, streaming lists, film music on the ticker, Trending and Latest; casting labelled Behind the scenes | The front mixed the film press in; no topic rule for the front; "making of" matched BTS | Front (ticker, Trending, Latest default, static snapshot) from the cinematography stream only, film press in its own tab; off-topic rule on the front, Videos and Podcasts; gatherer penalties with scope "cinematography" (filter-rules v5); casting never BTS; at most two stories per outlet per day in Latest ("+N more from …") |

Not done: restoring the footer links (Archive, Editor's Picks, Sources, RSS) asked in the repair brief — the owner removed them on purpose the same day, and Editor's Picks no longer exists. RSS stays linked in `<head>`.

## Strict filter overhaul — 5 Dec 2026

Found in the last four archive days: republisher copies (MSN, Yahoo), a press-release site (Wisevoter), a CineD event promotion, a ShotDeck/Aputure social prompt, film-music and celebrity podcast episodes on Videos and Podcasts, casting news labelled Behind the scenes.

Done: four-layer gate (`screen()`, `syndicated()`, `trustOf()` in `scripts/lib/classify.mjs`), used by the gatherer and by `build-indexes.mjs` (search entries `off`, `data/feed/offfront.json`, `data/feed/topics.json`); 35 real-headline cases in `tests/test-classify.mjs` (CI and every publishing run); Reviews and Box Office out of the Home sub tabs; Trending now without the (i) note; day headers `<h3>` under "Latest news"; RSS feeds listed on Sources (already in `<head>`); cross-format badges; gear chips on cards; "This week in cinematography"; craft pillars with archive counts; Saved collections and "Save quote to notes"; Jina circuit breaker; related stories by DoP, film, gear; ceremony start times in GMT+7 where announced (Golden Globes, Oscars); "In the press" removed from film camera facts; Entertainment Weekly as a film-press source (Google News site search).

Not done: start times for ceremonies whose organisers have not published one (BIFA, Critics Choice and the rest show "Time not announced"); repository "About" metadata (repository settings cannot be written from this environment); the duplicate Search / Browse by date bar is kept (it sits in two separate views, one visible at a time); footer untouched as asked.
