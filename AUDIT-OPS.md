# Operational audit — 5 Dec 2026

Scope: pipeline reliability, data integrity, backup/restore, frontend runtime and performance, security and
observability of The DoP Gazette. No redesign; findings are listed only when reproduced (command, run log or
measurement). Previous acceptance record: `AUDIT.md`. Architecture and data formats: `docs/ARCHITECTURE.md`.

## 1. Executive summary

- **Overall condition:** sound. Scheduled gathering ran 75 times in the 18.7 h of history available (largest gap
  31 min), every archive day is present, ids and URLs are unique, the id-map and search index match the archive,
  and the live site (checked by `tests/live.cjs` in the deploy job) loads every route without JavaScript errors.
- **Most serious risk found (P0):** **there was no backup.** The weekly backup workflow failed at its own archive
  check on every run (`tar -tzf | grep -q` under `pipefail`), so no Release had ever been created. Fixed, tested and run.
- **Other confirmed defects:** new code could stay off the site until the next data change (P1); Home layout
  jumped on load (CLS 1.13, P2); sites that refuse thumbnails were retried on every run, tripling run time and
  inflating the failure rate (P2); Search coverage compared against a count it can never reach (P3); one of this
  round's own edits made `update.yml` invalid YAML (caught before pushing; now guarded).
- **Main bottleneck:** the cinematography stream receives few new stories per run (0–2; ~40–60 a day) because
  nearly everything sources return is already archived (`rej.seen`) or not about cinematography (`rej.notCine`).
  This is the intended strict gate, now measurable in `runs.json` and Pipeline health; it was not loosened.

## 2. Findings (issue register)

| ID | Sev. | Subsystem | Finding | Evidence / reproduction | Root cause | Fix | Regression test |
|---|---|---|---|---|---|---|---|
| OPS-1 | P0 | Backup | Weekly backup never produced a Release; every run would fail | Run 47513116581 (dispatched): `tar: stdout: write error` → `::error::the archive has no data/feed/days`; `GET /releases` empty | `grep -q` exits at the first match, `tar` gets SIGPIPE, `pipefail` fails the pipeline | `scripts/backup-data.sh` lists to a file first; archive also holds main's watchlist, sources, event times, config (`main/`) | `tests/test-backup.sh` (deploy job) |
| OPS-2 | P0 | Backup | No restore procedure beyond prose; single month / story / config recovery not possible | `docs/ARCHITECTURE.md` (before) | — | `scripts/restore-data.mjs --full/--month/--day/--story/--config`, merges, never removes data | `tests/test-backup.sh`: full restore into empty dir, lost day, lost story, kept edits, dry run, refused bad backup |
| OPS-3 | P1 | Deploy | A push deploy waiting in the `gazette` queue can be replaced by a newer gather run; gather runs publish only when **data** changed, so new code stayed off the site until then | `update.yml` concurrency (one pending run per group; 1 dispatch run cancelled in history); `site-data.txt` hashed data only | Fingerprint ignored code | `site-data.txt` = `<data hash> code:<code hash>`; summary says "code … (data unchanged)" | `tests/test-pipeline.sh` scenario G2 |
| OPS-4 | P2 | Frontend | Home layout shift 1.134 (390 px), 0.705 (1280 px) | Playwright layout-shift entries: nav filled by script +42 px, util line wraps +21 px, empty pill row +31 px, Trending heading, lead skeleton 160–210 px short, static snapshot pushed by the sub-stories | Late content without reserved space | Reserved sizes: nav, util row (< 500 px), pill row (incl. 900–1079 px wrap), lead skeleton shaped like the lead, grey cards for 4 sub-stories, Trending heading kept while loading. Loaded page unchanged | `tests/smoke.cjs`: CLS < 0.1 at 390/768/1024/1280 px, data 600 ms late |
| OPS-5 | P2 | Gather | Thumbnail retries on sites that always refuse (ew.com 402/451, afcinema 403, cinematography.com 403, theasc 520…) every run | `runs.json`: failures 1–7 → 20–43 per run, duration 10 s → 50 s from 04:21 UTC; 13 ew.com errors in 25 runs | Per-story retry (`ni` ≤ 6) without a per-site limit | Per-site breaker: 3 failed runs → rest 1 day, doubling to 7 (`state.imgHosts`), success clears | `scripts/test-gather.mjs` (mock refusing site: rested, 0 requests next run, stories still gathered) |
| OPS-6 | P2 | Observability | No per-stage duration, no rejected-item counts, no build record, no anomaly checks | `gather-run.sh` summary had result + note only; `runs.json` no rejection reasons | — | Stage durations (summary + `runs.json` `stages`), `rej`, `imgSkip`, `build.json`, Pipeline health **Checks** with thresholds | Smoke (checks render; 6-h-old run, partial stage, missing day flagged); pipeline test K |
| OPS-7 | P2 | Tests | `scripts/test-gather.mjs` printed results but asserted nothing; not in CI | Source | — | 15 assertions; deploy job step | itself |
| OPS-8 | P3 | Search | "572 of 830 stories" while Search can list 797 (33 republisher copies are kept only for old links) | Smoke log | `index.json.total` counts all ids | `listed` in `search/index.json`; Search uses it | `scripts/test-data.mjs` (listed = monthly files) |
| OPS-9 | P1 (self-inflicted, not shipped) | CI | A step name with `: ` made `update.yml` invalid YAML (would stop every run) | PyYAML parse error at line 105 | Unquoted plain scalar | Quoted | `tests/check-js.mjs` scans workflow files |
| OPS-10 | P3 | Security | Dispatch input `mode` pasted into a `run:` script | `update.yml` | — | Read from env, validated `full|live` | check-js YAML scan; manual review |

Unconfirmed / not changed:
- **XSS:** hostile titles, snippets, source and DoP names, `javascript:`/`data:` links, images and audio across
  every route, reader, Search, Saved, theater and player: nothing ran, nothing rendered. No vulnerability;
  `tests/xss.cjs` now guards it (deploy job).
- **Startup loading:** Search shards are not fetched on Home (an earlier measurement had opened Search);
  `festivals.json` loads 2.5 s after start by design.
- **Duplicates:** 0 duplicate ids, 0 duplicate URLs in 830 stories. Two "🔴 Live: Pro Colorist AMA" streams share a
  title with different video ids: separate broadcasts, kept (no over-merge).
- **Watchlist workflow:** owner-only (`issue.user.login == repository_owner`), title/body through env. Safe.

## 3. System map

```
schedule :00/:30 ─┐   keepalive.yml (dispatches skipped slots; 5-min live mode)
push main ────────┤
dispatch ─────────┴─> update.yml (queue "gazette", never cancels a running job)
   gather job: gather-run.sh
     fetch data branch ─> gather.mjs (RSS, Google/Bing News, YouTube, Vimeo, podcasts, film press; classify.mjs gate)
       ─> festivals.mjs (6 h, optional) ─> live.mjs (optional) ─> build-indexes.mjs (incremental)
       ─> checks (days not shrinking, check-days, JSON, test-data) ─> data branch (single orphan commit, lease)
       ─> publish when site-data.txt differs (data or code): check-js, classify test, smoke ─> gh-pages
   deploy job (push): indexes, data tests, check-js, live, classify, overrides, incremental=full indexes, clusters,
       gather mock, pipeline, backup/restore, build, smoke, xss ─> gh-pages ─> version.txt check ─> live.cjs on production
backup.yml (Sun 03:41): backup-data.sh ─> Release data-backup-YYYY-MM-DD (4 kept)
watchlist.yml (owner issues) · feed-check.yml · wiki-find.yml (manual)
Browser: index.html + 11 ES modules (?v=<commit>) + sw.js (shell cache-by-version, data network-first, build.json/xml/txt network-only)
External: publishers' feeds, Google News, Bing News, YouTube, Vimeo, Apple Podcasts, Wikipedia/Wikidata, IMDb datasets,
When To Stream, Jina Reader (gather thumbnails; reader fallback in browser), Google Translate (reader)
Storage (browser): localStorage (saved, follow, notes, history, reader prefs), sessionStorage (scroll, Jina breaker), IndexedDB (reader cache, 80)
```

Single points of failure: GitHub Actions schedule (mitigated by keepalive), the data branch (now backed up weekly, restore tested),
Jina Reader (circuit breakers in gather and reader), Google News rate limits (engine cooldown).

## 4. Data integrity

- Archive: 830 stories, 7 days (29 Nov – 5 Dec), no missing day, no missing required field, no bad URL/date/language,
  no duplicate id or URL; id-map complete with no orphans; search lists 797 (33 republisher copies excluded on purpose).
- Thumbnails: 266 stories without a picture, 247 of them from 29–30 Nov (before the retry chain); this week 49 of 358.
- Incremental index = full rebuild (`tests/test-indexes.mjs`).
- Backup: first successful run 47517724576 → Release `data-backup-2026-12-05` (`data-2026-12-05.tar.gz`, 919 kB, data `680c50c`, main `edaf064`, 7 days, 831 stories). That asset was downloaded and restored into a temporary directory: 831 stories over 7 days back, config restored, indexes rebuilt (831 stories, 2 months), `test-data` 0 errors. Production data untouched.

## 5. Pipeline reliability (history available: 4 Dec 16:25 – 5 Dec 11:06 UTC)

- Gather runs: 75 successful (17 schedule, 40 keepalive dispatch, 18 push), 1 failed (push 05:40, 360 px overflow, fixed the same morning), 1 dispatch cancelled (pending replaced).
- Duration: median 4.8 min, p90 7.0 min per job; gather step 7–60 s (rose with the thumbnail retries, OPS-5).
- Keepalive: 40 "cancelled" are replacements by design (one watcher).
- Failure types (last 25 runs): thumbnails refused (403/402/451/520), Google News 429 with cooldown, postperspective fetch failures, one invalid feed (cinematography.world).

## 6. Frontend quality (local build, Chromium)

| Metric | Before | After |
|---|---|---|
| CLS 390 / 768 / 1024 / 1280 px | 1.134 / — / — / 0.705 | 0.001 / 0.012 / 0.005 / 0.004 |
| FCP / LCP (390 px, no throttling) | 172 / 684 ms | unchanged |
| LCP (390 px, 1.6 Mbit/s, 150 ms) | 2.7 s | unchanged |
| Transfer, first 4 s of Home (gzip) | 622 kB in 26 requests (festivals.json 222 kB, deferred 2.5 s) | unchanged |
| JS errors on every route (desktop, phone, 360/768 px) | 0 | 0 |

## 7. Security

- No confirmed vulnerability. Two sanitizing layers in the reader (allow-list + DOMPurify 3.1.6), `esc`/`safeUrl` on data sinks, hostile-data test added.
- Workflow permissions: `contents: write` (+ `issues: write`) only where saving/publishing/alerts need it; feed-check and wiki-find read-only; secrets only `GITHUB_TOKEN`, passed through env.
- Risks kept: actions referenced by major tag (`@v5`), not commit SHA; admin mode (`?admin=1`) is a convenience, not authentication (unchanged, documented); no CSP meta (inline JSON-LD and Google Fonts would need care).

## 8. Implementation and verification

Commits (main): `e386cca` backup/restore + xss test · `591fe0a` code fingerprint · `0a59b16` CLS · `0a1e51c` rejected counts + thumbnail breaker + gather assertions · `6d58080` Search listed · `1ef0e89` stage timings, build.json, Checks · `40e01ff` YAML/env · `2c9e84e` workflow YAML guard.

Tests: before 340 passing checks (13 suites); after 421 (15 suites: + `test-backup.sh`, `xss.cjs`; `test-gather.mjs` now asserts). Smoke 242 → 250, pipeline 11 → 13.

Deployment verification (deploy run 47516975277, commit `2c9e84e`, success): data tests, check-js (incl. workflow YAML scan), gather mock (15 assertions), pipeline 13/13, backup/restore, smoke (CLS 0.001 / 0.019 / 0.006 / 0.018 at 390/768/1024/1280 px; Checks and anomaly scenarios), xss all passed; GitHub Pages served the new `version.txt` on try 3; `tests/live.cjs` on https://ngnmphuc.github.io/dop-gazette/ passed (data files 200, last gather 0.5 h old, Watchlist 258 names, Search "Skyfall" 2 results over all 2 months / 798 stories, every route without an error, no JavaScript errors, no failed requests, no sideways scroll on a phone). The docs commit `edaf064` followed.

## 9. Remaining issues

- Production could not be opened from the audit environment (no route to github.io); production is verified by the deploy job's `version.txt` check and `tests/live.cjs` in a browser on GitHub's runner.
- Real-device checks (Android install, background audio, Media Session) were not possible here.
- Historical run data covers only 120 runs (~2.5 days): long-term trends need a longer log (e.g. a daily summary file).
- Actions pinned by tag; consider SHA pins. No CSP.
- Thumbnails of sites that block servers stay drawn cards (no paid image API by design).
