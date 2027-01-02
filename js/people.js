// people.js: the names inside a credit line. One rule for the pages, the Watchlist (scripts/award-watch.mjs) and the
// series data (27 Dec 2026: "Timothy Grucza, Jeremy Gould, Nick Kraus" was one person with one page).
// Pure function, no imports. Tests: tests/test-people.mjs.
var SOC = /,?\s*\b(?:ASC|BSC|AFC|CSC|AEC|FSF|ISC|ACS|SOC|AIC|BVK|PSC|HFC|ACO|NSC|DFF|SBC|SASC|HKSC|JSC|KSC|AMC|ABC|ADF|GBCT|ACC|ICSC|SCF|RSC|ACK|DAFB|HCA|LPS|SPC|IMAGO)\b\.?/g;
/** "\"Our History\" Christian Sprenger, ASC (Apple TV)", "A, B & C", "Name Episode 5: Ice Melts" → ["A", "B", "C"] */
function splitPeople(who) {
  var s = String(who || "").replace(/[\u200b-\u200f\ufeff]/g, "")
    .replace(/["“][^"“”]*["”]/g, " ")    // episode and film titles
    .replace(/\([^)]*\)/g, " ")          // (Network), (ASC), (lighting)
    .replace(/\bEpisodes?\s+\d+.*$/i, " ").replace(/,?\s*:.*$/, " ").replace(/\s+for\s*$/i, " ").replace(SOC, "").replace(/\s+/g, " ").trim(), seen = {};
  return s.split(/\s*(?:[,;/&•·]|\band\b|\bwith\b|\bund\b|\bet\b(?! al))\s*/i).map(function (n) { return n.replace(/^[\s.-]+|[\s,-]+$/g, ""); }).filter(function (n) {
    var k = n.toLowerCase(); if (seen[k] || n.length < 2 || n.length > 50 || /\d|@|https?:|not listed|\btba\b|various|camera team|\bcrew\b/i.test(n)) return false;
    // A name: two words or more with a capital, or a name in a script without spaces
    if (!/[\u3040-\u9fff\uac00-\ud7af]/.test(n) && !(/^\p{Lu}/u.test(n) && /\s/.test(n) && n.split(" ").length < 6)) return false;
    return seen[k] = true;
  });
}

// Resolve middle initials only within one credit list, and only for an unambiguous expansion.
function releaseDirectors(names) {
  const credits = new Map();
  for (const item of names || []) {
    const name = String(typeof item === "string" ? item : item?.n || "").trim();
    const key = name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
      .replace(/ł/g, "l").replace(/ø/g, "o").replace(/đ/g, "d")
      .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    if (!key) continue;
    const old = credits.get(key);
    if (!old || (/[^\x00-\x7f]/.test(name) && !/[^\x00-\x7f]/.test(old))) credits.set(key, name);
  }
  const keys = [...credits.keys()];
  const result = new Set();
  for (const key of keys) {
    const parts = key.split(" ");
    const initial = (part, i) => i > 0 && i < parts.length - 1 && part.length === 1;
    if (!parts.some(initial)) {
      result.add(credits.get(key));
      continue;
    }
    const matches = keys.filter(other => {
      const full = other.split(" ");
      return full.length === parts.length && parts.every((part, i) =>
        initial(part, i) ? full[i].length > 1 && full[i].startsWith(part) : full[i] === part);
    });
    result.add(credits.get(matches.length === 1 ? matches[0] : key));
  }
  return [...result];
}

export { splitPeople, releaseDirectors };
