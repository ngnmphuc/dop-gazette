// Display one item for each verified near-duplicate cluster. The underlying archive is untouched:
// clicking the representative still opens its reader page, where Related coverage lists the other publishers.
function normTitle(x) {
  return String(x.te || x.t || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}
function sourceKey(x) {
  const d = String(x.d || "").toLowerCase().replace(/^www\./, "").replace(/\/+$/, "");
  return d || String(x.s || "").toLowerCase().trim();
}
function quality(x) {
  return (x.cr ? 1000 : 0) + (Number(x.sc) || 0) + (x.n && x.n.length ? 2 : 0) +
    (x.i ? 1 : 0) + (x.m === "v" ? 0 : 1);
}
export function dedupeStories(list) {
  if (!Array.isArray(list) || list.length < 2) return list || [];
  const groups = new Map();
  list.forEach((x, i) => {
    if (!x) return;
    let key = x.cl && x.clv === 2 ? "cluster:" + x.cl : "";
    // Until the next gather run writes duplicate-cluster v2, still catch exact repeated headlines from different sources.
    if (!key) {
      const title = normTitle(x);
      if (title.length >= 28 && title.split(" ").length >= 5) key = "title:" + title;
    }
    if (!key) return;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ x, i });
  });
  const chosen = new Set();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const sources = new Set(group.map(({ x }) => sourceKey(x)));
    if (sources.size < 2) continue;
    const best = group.slice().sort((a, b) => quality(b.x) - quality(a.x) ||
      (Date.parse(b.x.at || b.x.p || 0) || 0) - (Date.parse(a.x.at || a.x.p || 0) || 0))[0];
    chosen.add(best.i);
  }
  const hidden = new Set();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const sources = new Set(group.map(({ x }) => sourceKey(x)));
    if (sources.size < 2) continue;
    const best = group.slice().sort((a, b) => quality(b.x) - quality(a.x) ||
      (Date.parse(b.x.at || b.x.p || 0) || 0) - (Date.parse(a.x.at || a.x.p || 0) || 0))[0];
    for (const item of group) if (item.i !== best.i) hidden.add(item.i);
  }
  return list.filter((x, i) => !hidden.has(i));
}
export function dedupeSearchRows(rows) {
  const seen = new Set();
  return rows.filter((row) => {
    const x = row && row.e;
    if (!x) return true;
    let key = x.cl && x.clv === 2 ? "cluster:" + x.cl : "";
    if (!key) {
      const title = normTitle(x);
      if (title.length >= 28 && title.split(" ").length >= 5) key = "title:" + title;
    }
    if (!key) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
