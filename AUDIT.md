# Audit — 5 Dec 2026

Baseline (before this round): `build-indexes` ok · `test-data` ok (2 warnings) · `check-js` 0 failures · `publish` (build) ok · `smoke` all passed · `test-pipeline` 11/11 · `test-live` all passed.

Only findings backed by code or a test run are listed. "Already in place" lists what the brief asks for that exists and works, so it is kept, not rebuilt.

## Bugs

| Sev. | Finding | Evidence |
|---|---|---|
| High | The gatherer treats every HTTP failure alike: `get()` throws `"HTTP " + status`; a 429 (rate limited) counts like a 404, `Retry-After` is ignored, and the cooldown (`skipFeed`) starts only after 4 failures of any kind. | `scripts/gather.mjs` `get()`, `feedFail()`, `skipFeed()` |
| Medium | The same story is archived twice under two ids (same title, same source). | `test-data` warnings: `fd8ef714602`, `fe253b4b52c`, `f8c4f6fb219` (“🔴 Live: Pro Colorist AMA”) |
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

- `index.html` has 11 `<h1>`, but only `#v-home` is not `hidden`, and its `<h1>` is the only one in a visible section; every other view is `hidden` + `inert`. The smoke test checks one visible `<h1>` per route.
- The audio player starts `hidden`; owner tools are in `<template>`; `#errWrap` is empty until an error.

## Already in place (kept)

`mediaSession` with seek ±15/30 s and resume by episode (`js/media.js`); lazy-image normalisation (`data-src`, `data-lazy-src`, `srcset`) and a "no text / bot wall" check before the reader shows a fallback card (`js/reader.js`); DOMPurify plus allowlist; translation cache; RSS `feed.xml`; JSON-LD in `index.html`; accent-insensitive search; Follow; Export/Import backup.
