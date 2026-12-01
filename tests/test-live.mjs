// Unit test of the live winners matcher (scripts/lib/live-match.mjs): node tests/test-live.mjs
import { pageLines, findWinners } from "../scripts/lib/live-match.mjs";

const cats = [
  { a: "Best Picture", n: [{ t: "One Battle After Another", who: "producers" }, { t: "Bugonia", who: "producers" }, { t: "Hamnet", who: "producers" }] },
  { a: "Best Director", n: [{ t: "One Battle After Another", who: "Paul Thomas Anderson" }, { t: "Hamnet", who: "Chloé Zhao" }] },
  { a: "Best Cinematography", n: [{ t: "Frankenstein", who: "Dan Laustsen" }, { t: "Sinners", who: "Autumn Durald Arkapaw" }, { t: "Train Dreams", who: "Adolpho Veloso" }] },
  { a: "Best Documentary Feature Film", n: [{ t: "The Perfect Neighbor", who: "Geeta Gandbhir" }, { t: "Cover-Up", who: "Laura Poitras" }] },
];
let fails = 0;
const t = (name, html, want) => {
  const got = findWinners(pageLines(html), cats);
  const g = Object.fromEntries(Object.entries(got).map(([k, v]) => [k, v.t]));
  const ok = JSON.stringify(g, Object.keys(g).sort()) === JSON.stringify(want, Object.keys(want).sort());
  if (!ok) fails++;
  console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "\n       got  " + JSON.stringify(g) + "\n       want " + JSON.stringify(want)));
};

t("nominees page before the ceremony: no winners",
  "<h2>Best Picture</h2><ul><li>One Battle After Another</li><li>Bugonia</li><li>Hamnet</li></ul><h2>Best Cinematography</h2><ul><li>Frankenstein – Dan Laustsen</li><li>Sinners – Autumn Durald Arkapaw</li><li>Train Dreams – Adolpho Veloso</li></ul>", {});
t("live page: winner labels on two categories only",
  "<h2>Best Picture</h2><ul><li>One Battle After Another</li><li>Bugonia</li><li>Hamnet</li></ul><h2>Best Cinematography</h2><ul><li>Frankenstein – Dan Laustsen</li><li><span>Winner</span> Sinners – Autumn Durald Arkapaw</li><li>Train Dreams</li></ul><h2>Best Director</h2><p>WINNER</p><p>Paul Thomas Anderson, One Battle After Another</p><p>Chloé Zhao, Hamnet</p>",
  { "Best Cinematography": "Sinners", "Best Director": "One Battle After Another" });
t("press list with (WINNER) after the name",
  "<p><strong>BEST PICTURE</strong></p><p>One Battle After Another (WINNER)<br>Bugonia<br>Hamnet</p><p><strong>CINEMATOGRAPHY</strong><br>Frankenstein<br>Sinners<br>Train Dreams – WINNER</p>",
  { "Best Picture": "One Battle After Another", "Best Cinematography": "Train Dreams" });
t("winners-only results page",
  "<h3>Best Picture</h3><p>Hamnet</p><h3>Best Cinematography</h3><p>Adolpho Veloso, Train Dreams</p><h3>Best Documentary Feature Film</h3><p>The Perfect Neighbor</p>",
  { "Best Picture": "Hamnet", "Best Cinematography": "Train Dreams", "Best Documentary Feature Film": "The Perfect Neighbor" });
t("'Best Director' is not read inside 'Best Documentary Feature Film'",
  "<h3>Best Documentary Feature Film</h3><p>Cover-Up</p>", { "Best Documentary Feature Film": "Cover-Up" });
t("accents and punctuation",
  "<h3>Best Director</h3><p>Chloe Zhao — “Hamnet”</p>", { "Best Director": "Hamnet" });
t("two winners marked in one category: dropped",
  "<h3>Best Cinematography</h3><p>Winner: Sinners</p><p>Winner: Frankenstein</p>", {});
t("a page naming a past winner in running text gives nothing",
  "<p>Last year's winner Bugonia was not nominated this time for Best Picture, which went to the nominees announced today: One Battle After Another, Bugonia and Hamnet.</p>", {});
console.log(fails ? `Live matcher: ${fails} failures` : "Live matcher: all passed");
process.exit(fails ? 1 : 0);
