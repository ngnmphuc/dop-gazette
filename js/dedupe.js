// One representative per verified duplicate cluster. Stories remain in the archive and are reachable from
// the representative's reader page through its Related coverage section.
function normTitle(x) {
  return String(x && (x.te || x.t) || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}
function sourceKey(x) {
  const d = String(x && x.d || "").toLowerCase().replace(/^www\./, "").replace(/\/+$/, "");
  return d || String(x && x.s || "").toLowerCase().trim();
}
function quality(x) {
  return (x && x.cr ? 1000 : 0) + (Number(x && x.sc) || 0) + (x && x.n && x.n.length ? 2 : 0) +
    (x && x.i ? 1 : 0) + (x && x.m === "v" ? 0 : 1);
}
function duplicateOwners(duplicates, groups) {
  const owners = Object.create(null);
  Object.entries(duplicates || {}).forEach(([id, rep]) => { owners[id] = rep; owners[rep] = rep; });
  Object.entries(groups || {}).forEach(([rep, members]) => {
    owners[rep] = rep;
    (Array.isArray(members) ? members : []).forEach((id) => { owners[id] = rep; });
  });
  return owners;
}
function duplicateKey(x, owners) {
  if (!x) return "";
  const rep = owners && owners[x.id] || x.dup;
  if (rep) return "cluster:" + rep;
  if (x.cl && x.clv === 2) return "cluster:" + String(x.cl).replace(/^c/, "");
  // Before the next gather/index run, catch exact repeated headlines from independent publishers.
  const title = normTitle(x);
  if (title.length >= 28 && title.split(" ").length >= 5) return "title:" + title;
  return "";
}
function collapse(list, owners) {
  const groups = new Map();
  const storyOf = (x) => x && x.e && typeof x.e === "object" ? x.e : x;
  list.forEach((x, i) => {
    if (!x) return;
    const story = storyOf(x);
    const key = duplicateKey(story, owners);
    if (!key) return;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ x, story, i });
  });
  const hidden = new Set();
  for (const [key, group] of groups) {
    if (group.length < 2 || new Set(group.map(({ story }) => sourceKey(story))).size < 2) continue;
    const repId = key.indexOf("cluster:") === 0 ? key.slice(8) : "";
    const best = group.find(({ story }) => repId && story.id === repId) ||
      group.slice().sort((a, b) => quality(b.story) - quality(a.story) ||
        (Date.parse(b.story.at || b.story.p || 0) || 0) - (Date.parse(a.story.at || a.story.p || 0) || 0))[0];
    for (const item of group) if (item.i !== best.i) hidden.add(item.i);
  }
  return list.filter((x, i) => !hidden.has(i));
}
function dedupeStories(list, duplicates, groups) {
  if (!Array.isArray(list) || list.length < 2) return list || [];
  return collapse(list, duplicateOwners(duplicates, groups));
}
function dedupeSearchRows(rows, duplicates, groups) {
  if (!Array.isArray(rows) || rows.length < 2) return rows || [];
  const owners = duplicateOwners(duplicates, groups);
  // The monthly search index stores only the duplicate -> representative edge. Reconstruct the reverse
  // edge so the representative is grouped with its copies even when it has no own "dup" field.
  rows.forEach((row) => {
    const e = row && row.e;
    if (e && e.dup) { owners[e.id] = e.dup; owners[e.dup] = e.dup; }
  });
  return collapse(rows, owners);
}

export { duplicateOwners, duplicateKey, dedupeStories, dedupeSearchRows };
