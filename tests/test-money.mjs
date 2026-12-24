#!/usr/bin/env node
// Budgets and box office in US dollars (js/money.js), and the event logos (js/eventlogos.js).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { toUSD } from "../js/money.js";
import { EVENT_LOGO } from "../js/eventlogos.js";
const t = (v, y = 2026) => { const m = toUSD(v, y); return m && m.t; };
// Dollars stay as the source gives them
assert.equal(t("$30 million"), "$30 million");
assert.equal(t("US$111.5 million"), "$111.5 million");
assert.equal(t("$250–270 million"), "$250–270 million");
assert.equal(t("$150 million+"), "$150 million+");
assert.equal(t("$1.063 billion"), "$1.06 billion");
assert.equal(t("$600,000–750,000"), "$600,000–750,000");
assert.equal(t("$57,194"), "$57,194");
assert.equal(toUSD("$30 million").from, "");
// A dollar figure the source gives itself comes before any conversion
assert.equal(t("R$27 million ($5 million)"), "$5 million");
assert.equal(t("HK$300 million(~$39 million)"), "$39 million");
assert.equal(t("€2.6 million (Spain)$7 million"), "$7 million");
assert.equal(t("6,183,809 EGP = $114,240.06 USD (Egypt)"), "$114,240");
// Other currencies are converted, marked ≈, and keep the original amount
const eur = toUSD("€41.4 million (Spain)", 2026);
assert.match(eur.t, /^≈ \$4[5-9] million$/);
assert.match(eur.from, /^€41\.4 million \(Spain\) at the average rate of 2026$/);
assert.equal(t("€8,5 million"), t("€8.5 million"));
assert.match(t("₩17 billion"), /^≈ \$1[12] million$/);
assert.match(t("HK$23 million"), /^≈ \$2\.9 million$/);
assert.match(t("NTD$80 million"), /^≈ \$2\.5 million$/);
assert.match(t("120 crore"), /^≈ \$1[34] million$/);
assert.notEqual(t("€10 million", 2011), t("€10 million", 2015), "the rate is that of the film's year");
// No currency, or one that could be two: nothing is guessed
for (const v of ["5 million", "¥144 million", "", null, "TBA"]) assert.equal(toUSD(v), null, String(v));
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), C = JSON.parse(fs.readFileSync(path.join(ROOT, "config/festivals.json"), "utf8"));
const ids = new Set(Object.values(C).filter(Array.isArray).flat().map((e) => e && e.id));
for (const [k, u] of Object.entries(EVENT_LOGO)) { assert.ok(ids.has(k), "logo of an unknown event: " + k); assert.match(u, /^https:\/\/(?:upload|thumb)\.wikimedia\.org\//); }
console.log("Money and logo tests passed");
