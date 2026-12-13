# The DoP Gazette

Cinematography news from around the world, gathered automatically: interviews, behind-the-scenes, masterclasses, podcasts, videos, film projects, festival line-ups and awards, with a searchable archive. Stories open inside the site (article text, YouTube/Vimeo player, podcast player); the source is always one click away.

**Site:** https://ngnmphuc.github.io/dop-gazette/

The site is static (GitHub Pages) and updated by scripts on GitHub Actions. No paid service, no database, no AI in the pipeline.

## How it updates

- `.github/workflows/update.yml` runs twice an hour (minutes 00 and 30). `keepalive.yml` starts a run when GitHub skips scheduled ones.
- Each run (`scripts/gather-run.sh`) gathers once, refreshes festival data every 6 hours, checks award results while a ceremony is live, rebuilds the archive indexes, runs the tests, saves the data and publishes the site only when readable content changed.
- Gathered data lives on the orphan branch `data` (one commit, replaced each run). `main` holds code, configuration and the watchlist. A run stops if the archive would shrink.
- `backup.yml` saves the `data` branch to Releases every Sunday (last 4 kept). `scripts/alert.sh` opens an issue after two failed runs in a row and closes it after two green runs in a row. `site-probe.yml` opens the live site in Chromium every two hours (`scripts/probe-site.cjs`: files, data consistency, freshness, rendering, `#read-` deep links, search, RSS, service worker, JS errors). `scripts/audit-data.mjs` checks that the archive, feed index, search index and id-map agree; every gather run runs it before saving. The Books tab (`#books`) lists cinematography, filmmaking and cinema books (Published, Coming Soon), rebuilt weekly by `.github/workflows/update-books.yml` (`scripts/fetch-books.mjs`: Shopify stores of the ASC, MACK and Damiani, Duclos Lenses, Wikipedia / Wikidata bibliographies, the Internet Archive, Crossref (Routledge / Focal Press and Bloomsbury monographs by DOI prefix and keyword), publisher catalogues of Faber, Michael Wiese and Taschen, Apple Books and Open Library covers, Google Books with the `GOOGLE_BOOKS_KEY` secret, Open Library, and `config/books-canon.json`), validated by `scripts/validate-books.mjs` and saved to the data branch. A failed publish can be retried without gathering: run the gather workflow with `mode: publish`.
- Run one now: **Actions → Gather news and update site → Run workflow**.

## What is gathered

- Bing News and Google News in 16 languages, rotating topics and watchlist names.
- RSS feeds of cinematography magazines, societies, blogs, the film press and gear sites; sites without a readable feed through Google News `site:` searches.
- YouTube channels (by channel id), Vimeo, podcasts (Apple Podcasts lookup, audio files kept for the in-site player).
- Only cinematography stories enter the main feed. A four-layer gate (`screen()` in `scripts/lib/classify.mjs`, tested on real headlines in `tests/test-classify.mjs`):
  1. republishers and press-release wires (MSN, Yahoo, Flipboard, Wisevoter, PR Newswire, GlobeNewswire…) are never gathered;
  2. headlines about politics, mainstream entertainment (casting, sitcoms, streaming lists, box office), other crafts (score, costume, make-up, casting), corporate PR and promotions are refused unless the headline itself has a core cinematography term; sport (sports outlets, leagues, clubs, fixtures, transfers, in several languages: `scripts/lib/sport.mjs`) is refused in both streams unless the story is a film or series about sport (cinematographer, director of photography, gaffer, anamorphic, 35mm/65mm, IMAX, ARRI, Panavision, Kodak); empty social prompts too;
  3. cinematography outlets pass (promotions and prompts aside), gear outlets need cine gear or technique, the film press, mixed channels and podcasts and searches need an explicit cinematography signal in the headline or opening; watchlist names count only next to film or camera context, and not beside music or business cues (namesakes); society letters (ASC, BSC…) count only as a credit after a person's name or with the society's own events ("Hertha BSC" and "BSC Young Boys" are football clubs);
  4. `scripts/build-indexes.mjs` re-screens the archive with the current gate: stories gathered under older rules that now fail stay in the archive (and keep their links) but leave the front, Videos, Podcasts and default Search (`data/feed/offfront.json`).
  General film news goes to a separate stream (`data/film/`), shown in the "Film News" tab of Latest and the Film News sub tab. Its archive is kept by day (`data/film/days/`, "Load stories from …" opens older days) for 12 months (`limits.filmKeepDays`), then deleted; the cinematography archive is kept for good. Film press keeps the film-news rule it had before the 5 December upgrades (film and craft outlets, recent stories with film context); only republisher and press-release copies are left out.
- Non-English headlines and snippets are machine-translated to English; the original title is shown underneath.
- Thumbnails come from the source (feed image, og:image, YouTube, podcast artwork). Pages that block GitHub's servers are read again through Jina Reader; stories with no picture show a generated title card.
- Republished copies (MSN, Yahoo, AOL, Flipboard, NewsBreak) are skipped; stories about the same event are grouped and the best source leads.

## Pages

- **Home:** "This week in cinematography" (five craft stories of the week), "Also as podcast / video" badges when the same film and cinematographer appear in another format within 48 hours. The front is cinematography only: the ticker, Trending now (stories several outlets ran in 48 h) and Latest news by day, every story listed newest first (no per-outlet or per-day cap; "Show more" loads further batches). The film press has its own tab in Latest. Politics, casting, streaming lists, film music and celebrity features stay off the front, Videos and Podcasts. Sub tabs: Cinematography, Film News (the film press stream), Interviews, BTS, Masterclass, Analysis, Film Projects, Tech, Crafts (Reviews and Box Office links still open).
- **Video series:** a channel's numbered series ("… | Road to Pro 1.6") or a show posted again under one title folds into its newest video, on Home, section lists and the Videos grid ("Series · … · all N").
- **Trending Films:** films in recent festival line-ups and awards, ranked by press coverage, festival run and IMDb votes.
- **Film facts:** every film card shows Director, Cinematographer, IMDb, RT, Budget, Box office, Aspect ratio, Camera, Lenses and First release, with **TBA** where no source has them yet.
- **Film press filter:** stories from the trade press's Film and Awards section feeds (Variety, The Hollywood Reporter, Deadline, IndieWire, TheWrap) go to Film News unfiltered; their TV sections keep scripted series only (no talk shows, reality, sport or broadcaster business); the same news event from several outlets within 48 hours shows once with "Also covered by". The trade press's section feeds are read every run, two pages deep. Films of the current festival and awards season are searched by title for cinematography coverage (interviews, technical breakdowns), a few films a run. Other film press keeps film and scripted series news (production, casting, festivals, awards, box office, reviews, interviews); sport, music-industry and political news, celebrity private life and gossip, reality and talk shows, stage shows, food and drink, merchandise, software releases, celebrity fashion, gossip outlets, click lists, database pages and promotions are left out. Film news from outside the US and Europe comes from Variety Asia, THR Asia, Deadline International, Eiga.com, Cinema Today, the South China Morning Post (Culture), Eastern Kicks, Windows on Worlds, ScreenAnarchy, Cinema Escapist, The Hindu, Rappler, LatAm cinema and others, plus trade-press searches for Korean, Japanese, Chinese, Southeast Asian, South Asian, African, Latin American and Middle Eastern cinema.
- **Trending now:** one list of the stories several outlets cover, cinematography and Film News together (no category buttons since 11 Dec 2026). Award alerts (browser notifications) and Saved were removed on 11 Dec 2026.
- **Books (`#books`):** a weekly catalogue (`.github/workflows/update-books.yml`, `scripts/fetch-books.mjs`) with two shelves, Published and Coming Soon, and two topics, Cinematography and Filmmaking. Sources: Crossref (books, monographs and edited books; Routledge / Focal Press and Bloomsbury found by DOI prefix 10.4324 / 10.5040 and keyword, trusted publishers with a craft title only; their bot-protected sites are not scraped; set `CROSSREF_MAILTO` as a repository variable or secret for the polite pool), publisher catalogues (Faber, Michael Wiese, Taschen), the ASC Store, Duclos Lenses, MACK and Damiani (Shopify JSON; Damiani only for books naming a cinematographer or cinema; A24 was dropped, nearly all screenplays), Google Books and Open Library (both also searched by author over about 410 cinematographers: the Watchlist plus `config/dop-authors.json`, rotated with `data/books-state.json`) and an Essential Canon (`config/books-canon.json`). Screenplay editions are left out; books about screenwriting stay. Covers follow a waterfall over every ISBN of a book, print editions first: Google Books, Open Library, Apple Books (iTunes Search), then Open Library covers by ISBN. Two formats of one edition merge (all ISBNs in `isbns`); of two editions only the newer is kept, without the older one's cover or ISBN. Store editions merge with the book; covers from Google Books and Open Library are downloaded and checked, and an image shared by two different books is dropped (the card then shows a typographic jacket). Each book lists the cinematographers it is by or about (`matchedDops`): badges on the card filter the shelf (`#books-dop-<slug>`), and the Watchlist, DoP pages and Search link to them. Each book carries `publishDate` (only as precise as the source), `publishYear`, `sortDate` and a shelf: `upcoming` (a future date), `announced` (forthcoming with no date), `new_release` (12 months), `canon` or `backlist`; the page shows Published (new_release, canon, backlist) under year headers, newest first, and Coming Soon (upcoming by year, nearest first, then "Announced · date TBA"). A cinematographer's shelf is a bibliography with both sections, newest first. The DoP's role (`contributorRole`: author, editor, co-author, photographer, subject) and exhibition catalogues show as badges; a backlist book without a shop link gets WorldCat and AbeBooks search links. `config/books-biblio-supplements.json` takes hand-checked entries (each needs a `source`).
- **DoP profiles (Watchlist):** each Watchlist row (and each DoP page) opens a panel with the cinematographer's Filmography, Awards won and Nominations as plain text (no images, no links on the rows). Data: `data/dop-profiles.json`, loaded only when a profile is first opened, rebuilt weekly by `.github/workflows/update-dop-profiles.yml` (Sundays 05:00 UTC; `scripts/fetch-dop-profiles.mjs`, about 50 cinematographers per run, least recently checked first) from the IMDb non-commercial datasets (`title.principals`, `title.episode`, `title.basics`, `name.basics`; streamed through gunzip, never saved), Wikidata (P344 director of photography, P166 awards, P1411 nominations), English Wikipedia (filmography and awards tables, "List of awards and nominations received by …") and TMDB when a `TMDB_API_KEY` or `TMDB_TOKEN` secret exists. Validated by `scripts/validate-dop-profiles.mjs`; a source that fails keeps the earlier profile. Information courtesy of IMDb (imdb.com), used with permission.
- **Releases:** upcoming US theatrical and streaming dates (subscription service or digital rental/purchase, from When To Stream) and US Blu-ray / 4K dates (Blu-ray.com release calendar), by day; films of the festival line-ups are marked; a Watchlist DoPs tab gathers releases shot by tracked cinematographers and names them on each film (cinematographers from Wikidata; the other tabs name none).
- **Home Video:** official US streaming / digital and Blu-ray / 4K dates of notable films only (festival and award films, Watchlist cinematographers' films, blockbusters, manual pins in `config/home-video-watchlist.json`), built every 6 hours by `scripts/fetch-home-video.mjs` (`.github/workflows/update-home-video.yml`) from the Releases calendar and the festival data, kept 12 months after release. A count on the tab shows films that reached home since your last visit. Links go to legal watch/buy pages (When To Stream, Blu-ray.com, IMDb, Letterboxd) and subtitle searches (SubDL, OpenSubtitles, Subsource); edit them in `js/homevideoconfig.js`. With a `TMDB_API_KEY` secret, US watch providers (TMDB) are shown.
- **Festivals & Awards:** upcoming editions with dated sources and, where a broadcaster or the academy announced it, the ceremony date and start time shown in GMT+7 (`data/event-times.json`, hand-edited with sources), line-ups, nominees and winners from Wikipedia/Wikidata, camera prizes, live results during ceremonies (official pages and trade press).
- **Watchlist:** tracked cinematographers with archive counts. **Award season:** cinematographers nominated for or winning a cinematography prize at a festival or awards under way (from 60 days before it to 30 days after) join the watchlist automatically (`scripts/award-watch.mjs`, each gather run, committed to `main`), show their prize under their name, and are searched first on every run while it lasts (the "Award season" chip keeps their stories).
- **Videos** (grid and theater player) and **Podcasts** (player that keeps playing across pages and remembers the position).
- **Search** across the whole archive with filters (type, language, source, date) and suggestions; automatic gear and topic labels are not shown (they were too often wrong); **Browse by date** opens the archive by day.
- RSS: `rss.xml` (same as `feed.xml`), `rss-interviews.xml`, `rss-podcasts.xml`, `rss-gear.xml`.
- Dark theme only (the Light/Dark button was removed on 11 Dec 2026).
- Installable as an app (PWA, offline copy of loaded stories).

## Reading inside the site

Article text is fetched in the reader's browser when a story is opened (the publisher's WordPress API, otherwise Jina Reader + Mozilla Readability), cleaned through an allow-list and DOMPurify, and cached in IndexedDB (80 stories). Nothing from the articles is stored in this repository. When the text cannot be fetched (paywall, bot protection, timeout) the page shows the summary and a link to the original. After three failed Jina Reader requests in a row the reader pauses Jina for ten minutes and shows the editorial brief at once. Related stories (same cinematographer, film or gear) close the page.

## Owner tools

- **Admin mode:** open the site with `?admin=1` (`?admin=0` or the Exit button turns it off). It shows the add/remove watchlist form, new domains and the gather log. It is a convenience, not a security measure.
- **Watchlist:** issues titled `Add DoP: <name>` or `Remove DoP: <name>` opened by the repository owner update `data/watchlist.json` (`watchlist.yml`).
- **Corrections:** `config/overrides.json` changes a story's type, tags or cinematographers, or hides it (by id or URL). `config/filter-rules.json` adds filter terms and headline patterns.
- **Sources:** `config/gather.json` (feeds, site searches, podcasts, YouTube channels, queries, blocked domains). New feeds found automatically wait in `state.auto.pending` until their domain is added to `approvedFeeds`.
- **Festivals:** `config/festivals.json` (editions, verified dates with sources, ceremonies). `wiki-find.yml` finds Wikipedia page names for new editions; `feed-check.yml` tests candidate feeds.
- **Pipeline health:** `#sources-health` on the site.

## Develop and test

```
bash scripts/pull-data.sh                 # copy the data branch into data/
node scripts/build-indexes.mjs            # archive indexes (id-map, search, dop-stats)
node scripts/test-data.mjs                # data checks
node tests/check-js.mjs                   # module syntax and imports
BUILD_ONLY=1 RUNNER_TEMP=/tmp bash scripts/publish.sh
npm i --no-save playwright && npx playwright install chromium
node tests/smoke.cjs /tmp/gazette-site    # browser tests
bash tests/test-pipeline.sh               # gather-run.sh failure cases
node scripts/test-gather.mjs              # gatherer against a local mock server
```

Unit tests: `tests/test-cluster.mjs`, `test-indexes.mjs`, `test-overrides.mjs`, `test-live.mjs`. All of these run in CI before anything is published.

Architecture, data formats and troubleshooting (in Vietnamese): [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Credits and limits

Texts and images belong to their publishers; each story links to its source. Festival data and posters come from Wikipedia and Wikidata; ratings from the IMDb non-commercial datasets (with attribution); release dates from Wikidata and When To Stream. Instagram, TikTok and Facebook are not gathered (no open source, terms forbid scraping). Data from Wikipedia may lag the official festival pages.

The repository is public: the site, the watchlist and the source list are visible to anyone.
