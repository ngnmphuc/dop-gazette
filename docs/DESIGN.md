# Design system — "Cinematic editorial" (5 Dec 2026)

All tokens live at the top of `css/app.css` (`:root`, then the dark set under `prefers-color-scheme: dark` unless `data-theme="light"`, and under `data-theme="dark"`). The navigation button cycles System → Light → Dark (`localStorage` `dopGazette.theme`, applied in `<head>` before the first paint).

## Colour

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#FBFAF6` paper | `#121315` | page |
| `--bg2` | `#F2EFE7` | dark grey | bands, selected rows |
| `--ink` / `--head` | `#26241F` / `#161512` charcoal | warm white | text / headlines |
| `--mute` | `#66625A` | `#A29E95` | metadata (≥ 4.5:1 on `--bg`) |
| `--line` | `#E2DDD2` | `#2E3033` | 1 px rules |
| `--brand` | `#8E1B2D` burgundy | `#EE6276` | accent, links, section rules |
| `--onbrand` | white | `#140507` | text on the accent |
| `--film`, `--ok`, `--rest`, `--bad` | restrained category and status colours | | badges |

## Type

- Headlines: Noto Serif (`--f-head`), balanced wrapping.
- Body: Be Vietnam Pro (`--f-body`).
- Metadata, counts, dates, sources: JetBrains Mono (`--f-mono`), small, muted.
- Scale `--fs-*`, line heights `--lh-*`; running text ≤ 72 characters.

## Space, shape, motion

`--sp-1…8` spacing; `--w-text/read/page` widths; ratios `--ar-video` 16/9, `--ar-scope` 2.39/1, `--ar-photo` 3/2, `--ar-poster` 2/3; 1 px rules (`--bd`), almost no rounding, two restrained shadows; one focus ring (`--focus`); `prefers-reduced-motion` turns transitions off.

## Section patterns (Discover)

| Pattern | Where | Shape |
|---|---|---|
| Lead + four | Today's highlights | large picture + headline, four columns below |
| Day list | Latest stories | day rule, rows with small picture, 12 first + Show more |
| Numbered text list | Deep dive | 01–05, headline, two-line summary, no pictures |
| Picture row | Behind the frame | four 16:9 cards |
| Ranked table | Trending cinematographers | name, stories, outlets, latest date, Follow |
| Two lists | Films & projects, Festivals & awards | stage tags; credits with source line |
| Grid + list | Watch & listen | 16:9 thumbnails, episode list |
| Labelled rows | Editor's picks | "Editor's pick" label |

Research pages share `rs-*` classes: a coverage line, a main column of story lists, a side column of related people, films, equipment and topics (each with counts), and a source line under any derived data.

## Rules

- Automatic selections and editorial ones are labelled differently ("Selected automatically", "Editor's pick").
- Every derived fact carries its source (Wikipedia, Wikidata, the story it came from); being named in a story is never shown as use.
- Touch targets ≥ 24 px; one `<h1>` per view; tables have `scope`; no information by colour alone.
