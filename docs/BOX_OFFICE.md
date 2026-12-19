# Trending Films: box-office methodology

Trending Films uses reported box-office gross relative to reported production budget as one commercial signal. It is a comparison heuristic, not a calculation of studio profit or a verified break-even point.

## Gross-to-budget bands

| Reported gross ÷ production budget | Label |
|---:|---|
| Below 1.5× | Underperforming |
| 1.5× to below 2.5× | Below estimated break-even |
| 2.5× to below 3× | Near break-even |
| 3× to below 4× | Hit |
| 4× to below 5× | Big hit |
| 5× to below 10× | Major hit |
| 10× or more | Breakout hit |

The commonly cited 2.5× figure is only a rule of thumb. Actual break-even depends on production and financing costs, marketing and distribution (P&A), taxes, exhibitor/distributor splits by territory, distribution fees, contractual participations and later revenues such as streaming, television and home video. The label must not be presented as a confirmed profit/loss result.

## Data safeguards

- Both budget and gross must be present and parseable.
- Values must use matching currencies; no currency conversion is guessed.
- A budget expressed as a range (for example, $13–15 million) is not reduced to one endpoint.
- Territory-only or domestic gross figures (for example, Spain, Taiwan, North America or US-only) are excluded because they cannot fairly be compared with a whole-production budget.
- A value explicitly marked worldwide/global remains eligible.
- Missing or rejected figures produce no assessment; they do not count against a film.

The source metadata is gathered from the existing film-information pipeline (Wikipedia/Wikidata and shared film metadata). This feature does not add duplicate lookups or alter the data pipelines for Festivals & Awards, Releases or Home Video.

## Effect on Trending Films

- Box-office performance adds a modest ranking bonus: Hit +6, Big hit +9, Major hit +12, Breakout hit +15. Lower bands add no bonus.
- A film with a current press mention and a ratio of at least 3× may qualify as a press-led trend without a festival/award entry.
- Box office alone does not keep an old film trending and does not override the existing press/festival/award relevance rules.
- Films with missing or ineligible box-office data remain eligible through the existing editorial and awards criteria.

## Awards and multi-event qualification

Award nominations and wins are counted by distinct event edition and category, not by duplicated source records. The existing routes remain:
- Three or more distinct nominations across categories/events.
- Two or more distinct wins across categories/events.
- Meaningful award activity across at least two separate events (at least two distinct nomination/win category records).
- Recent press coverage combined with festival/award activity remains a qualification route.

This lets a film such as one with two Oscar nominations and one BAFTA nomination qualify without requiring all three nominations to come from one ceremony, while duplicate copies of the same event/category are counted once.
