# Implementation status

Checked on 24 Dec 2026 against the repository, the production data and the live site. Labels: DONE (implemented and
verified), PARTIAL, NOT IMPLEMENTED, BROKEN, BLOCKED, NOT VERIFIED (exists, not checked in this review).

| Area | Status | Evidence and what remains |
|---|---|---|
| Publishing stuck since 14:53 UTC, 23 Dec | DONE | Every run failed one smoke check. `filmMetadataFor` turned "two films share this title" (`false`) into "unknown" (`null`). Fixed in `16218d4`, deployed by run 51400042104, live build `23af3dd` read in a browser |
| Trending Films: no limit of 40, nominations across events | DONE | 334 eligible films instead of 40; nominees counted one by one; shortlists are not nominations. Opening time 13.4 s to 3.1–3.8 s at 4x CPU throttle |
| Camera Prize lists: posters and facts of nominees given without an ID | DONE | Seen live on 23 Dec 2026, build 754e3f2. The film is identified by cinematographer, or by one film of that title in the award's season; never by title alone. Oscars 2027: cards with a poster 44 to 95, with a camera 33 to 81. 974 empty title-only registry rows removed, 1,357 identified films unchanged |
| Trending Films: eligibility | PARTIAL | Besides 3 outlets / 3 nominations / 2 wins, the page still admits films with one story and one festival appearance, or 2 nominations and wins over 2 events (48 of 334). Kept until the owner decides |
| Film identity | PARTIAL | IDs, title + year and director are checked; same-title films stay apart. 907 films with an IMDb ID have no release year of their own (336 have a dated release to take it from) |
| Camera & Lens: identity | DONE | 9 series carried the equipment of a film with the same title; set aside under `quarantined`, not deleted. Title alone is never accepted |
| Camera & Lens: parser | DONE | Second Cinemateca page layout, film stock, recording format, full camera models. Gate: 20 films, 3 runs, identical results, camera 22/23, lens 25/27 against independent references (`scripts/camera-lens-gate.mjs`, run 51404477989) |
| Camera & Lens: lost runs | DONE | 8 of the 14 gather runs before the fix were stopped at 240 s before saving; the step now ends by itself and saves every 10 films |
| Camera & Lens: source status and provenance | DONE | SUCCESS, NO_DATA, BLOCKED, RATE_LIMITED, PARSE_ERROR, NETWORK_ERROR; name, address and date per field |
| Camera & Lens: other sources (ASC, ARRI, Panavision, Kodak) | NOT IMPLEMENTED | Only Cinemateca is read automatically |
| Books: owned books, and filmmaking / cinematography books the site finds itself | DONE | Owner's decision of 24 Dec 2026. `config/books-scope.json` = discover. Weekly search of publishers, bookshops, Crossref, Google Books, Open Library; `discoveryReject` leaves out scripts of one film, narrow film studies, art and photo books, optics. Earlier finds stay when a source is down (`config/books-discovered.json`, 302 titles). A store card joins the owned book |
| Books: metadata completeness | PARTIAL | Of the owned books 100 lack an ISBN, 17 a cover, 84 a description (of 165). Google Books' daily quota was used up on 23 Dec; the weekly run continues |
| Festivals & Awards: categories, statuses | PARTIAL | All categories of parsed pages kept; empty template rows removed. Eight festivals have no edition page to read: Shanghai, Clermont-Ferrand, Warsaw, Mar del Plata, Tallinn, Cairo, Tribeca, New York |
| Releases: VOD, Blu-ray, no DVD tab | DONE | Tabs read on the live site; "Title ( 2025 )" now gives a title and its year |
| Home Video, Torrent | NOT VERIFIED | Own tests pass; results not checked by hand |
| Film News | NOT VERIFIED | 228 checks pass, the SCIA story is rejected. The fixture has 373 headlines; the requested duplicate-pair sets do not exist yet |
| Saved, DoP Follows, Editor's Picks | NOT IMPLEMENTED | Removed at the owner's request on 5–11 Dec 2026 (CLAUDE.md). The later specification asks for them again: needs a decision |
| Failed and cancelled runs are not restarted | DONE | `tests/test-workflow-policy.mjs`; the scheduler counts any run of a slot, whatever its result |
| Publish verified on the live site | DONE | `scripts/verify-live.sh`: a gather run fails when the site stays stale |
| Backups | NOT VERIFIED | Weekly releases, restore test passes in CI |
| TMDB (HTTP 401) | NOT VERIFIED | Needs the repository secret to be checked by the owner |
| Shotlist (shortlists) | DONE | Owner's definition (24 Dec 2026): films shortlisted by an award or festival before the list is cut to the nominees. Shown as the category until the nominations, then kept under "Shortlists" on the event page; never counted as nominations. Source: `config/festival-nominations.json` (now: Oscars 2027) |
| Film cards: no source lines, one Release date | DONE | Owner, 24 Dec 2026. Trending, Festivals, Releases: no source credits, no IMDb / Rotten Tomatoes / Tech specs links; one Release date (theatrical, else the first festival or premiere date). IMDb's licence asks for one credit line: it is in the footer |
| Festivals & Awards: one Upcoming list | PARTIAL | The name of the event is the headline; day, hour (GMT+7) and distance in a narrow column beside it. No logos or posters. Start times only from announcements (`data/event-times.json`) |
| Home, quieter | PARTIAL | One line of navigation, two topics instead of six, twelve latest stories; about half the length |
| In their own words, any year | PARTIAL | `data/dop-words.json`, on the cinematographer's page only. YouTube has no search feed, so videos come only through Google News and Wikipedia references |
| Torrent: film facts as in Trending | PARTIAL | `filmFacts` shared |
| Money in US dollars | PARTIAL | `js/money.js`: the source's own dollar figure, else converted at the average rate of the film's year, marked ≈. Not read from Box Office Mojo: its conditions of use forbid automated reading without written consent |
| Blu-ray date on film cards | PARTIAL | `bd` in `data/film-metadata.json`, from the physical-release calendars; replaces Streaming. 4K-only rows and reissues do not count |
| Releases: genre, director, cinematographer, rating, box office; Blu-ray new films only | DONE | From Wikidata and IMDb's dataset; re-read every 4 days in cinemas. Films nobody has described yet show TBA |
| Cinematography gate | DONE | `js/cinegate.js`, one set of rules for pages and gather, `tests/test-cinegate.mjs` on real headlines. The live list went from 400 to 218 stories |
| Obituaries | DONE | One story per person, one a day in Film News, never in the lead or topic blocks |
| Home in two parts | DONE | `js/home.js`; Cinematography and Film News, tabs, poster strip, a block per topic. Read live on 24 Dec 2026 |
| Cinematographer page | DONE | `js/dop.js` replaces the dialog; posters from English Wikipedia in the daily profile run (4,968 posters). "Won" counts only prizes of cinematography |
| Books: light, color & composition; reissues; Storaro | PARTIAL | Two shelves again (24 Dec 2026): a coming edition is in Coming Soon with the tag New edition. No "Personal library" or "Essential Canon" tag. Writing with Light: exact records (`exact`, `exactSeries` in `config/books-biblio-supplements.json`), each volume with its own date, ISBN and cover |
| Watchlist from nominations | DONE | Every film cinematography nominee of the past year and of announced awards; 91 names added on the first run (289 to 380); "Making of" searches for award names bring their first interviews |
| Film facts: refresh rule | DONE | `scripts/lib/film-refresh.mjs`: 2 days in cinemas, never again once complete and out of cinemas, otherwise until complete |
| Cameras from the trade press | PARTIAL | `config/camera-lens-curated.json`, 16 films read by hand, only empty fields filled. Not automatic |
| Film News: five subjects, reject codes, sources | PARTIAL | filter-v4 version 9 rules, `js/filmpillars.js`. Archive of 5,928: 4,140 kept before, 2,790 now. CineMontage, Sabzian and The Guardian (Film) by site search: no feed GitHub can read. Not added: Deadline Production Value (no item since Aug 2024), Creative Screenwriting (no feed). Film Business Asia removed (dead) |
| Cinematography: five subjects, reject codes, sources | PARTIAL | filter-v4 version 10, `cinePillar`. Archive of 1,794: 953 kept before, 1,074 now. Added IMAGO, ACS and its magazine, Camera & Light, ZEISS Lenspire, Mixing Light; by site search Kodak, Leitz, Colorist Society, Lowepost. Not added: Sony Cine (feed ended 2023, not in Google News), Panavision site (credit lists only), Cinelenses (unreachable). Viltrox removed: all still photography |
| Home: column rules; podcasts in Podcasts; nominations by film year | PARTIAL | `js/home.js` |
| 25 Dec 2026: rules under Home titles, pop and promo stories out of Film News, Doomsday in Trending, prizes in color, Torrent and Books without dates, trailers or source links | DONE | Unit and smoke tests; `js/festivals.js`, `config/filter-v4.json` version 11 |
| In their own words by film, search of past films | PARTIAL | `js/wordfilm.js`, `scripts/fetch-dop-words.mjs`: three past films per name in each daily run, so older films fill in over several weeks |
| Film pages | REMOVED | Built and removed on 25 Dec 2026 at the owner's request; `film/*.html` lead to the award page |
| Frequent directors | DONE | Directors were not in the profiles; they come with the daily Wikidata poster query (`d`). Films without an English Wikipedia article have no director |
| Next Best Picture (site, podcast), The Big Picture | DONE | Feeds read as a stream; `tests/test-podfeed.mjs` on a 20 MB fixture |
| Videos, Podcasts: New and From the archive | DONE | Older videos from YouTube's own RSS of popular uploads and Google News, checked with oEmbed; about 100 names searched in a run |
| Podcasts: transcript that follows the voice | PARTIAL | Written on the listener's device (Whisper base). Works where the host lets a page read the sound (Libsyn, Art19, Megaphone, Podbean); Anchor/Spotify and Substack do not. No show in the list publishes its own transcript. Seen live on 25 Dec 2026 with Team Deakins. English from another language: not tried on a foreign-language episode |
| Videos: captions on, English first | NOT VERIFIED | YouTube and Vimeo player parameters are in every player (smoke test). Not seen playing: YouTube asks the test browser to sign in, and the ASC videos on Vimeo refuse to play on other sites |
| Live captions from the sound of the tab; one set of video controls | PARTIAL | Chrome and Edge on a computer only. Tested with the browser's real tab sound and stand-in players; not seen with a real YouTube video, which the test browser may not play |
| Instant captions with the browser's own recogniser | NOT VERIFIED | Chrome 139+ and recent Edge on a computer. Tested with the real sound of the tab and a stand-in recogniser: the test browser has no speech pack. Falls back to Whisper (tested) |
| Major film press (11 outlets) | DONE | 30 section feeds read in every run, relaxed rules, single-pass Gemini filter (decision, stream, category, story key, search words) with rule fallback, event groups by story key, TV desk routing, per-outlet report in the job summary |
| Techniques tab | DONE | 36 films, 218 techniques, each with a source; new cards written daily by Gemini after the pattern of the hand-written ones, each checked against its sources (`scripts/lib/technique-guide.mjs`, `scripts/auto-techniques.mjs`, `.github/workflows/techniques-auto.yml`) gated by `test-techniques.mjs` & `test-making.mjs` |
| Gemini pipelines | DONE | Two models by tier: `gemini-3.5-flash-lite` for everything, `gemini-helium` for techniques and the awards watcher only; paced calls, circuit breaker with partial save, 60,000 characters a request at most, text only (no File API, no video input, no HTML); daily jobs an hour apart; `tests/test-gemini-pipelines.mjs` |

Owner decisions, 24 Dec 2026: the 48 films that qualify for Trending by the older rules stay; Saved, DoP Follows and Editor's Picks stay removed; Byways, James Wong Howe and Something Like an Autobiography stay; Acting Emotions and Save the Cat! Writes a Novel added.
