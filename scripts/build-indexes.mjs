// Light indexes over the whole archive (data/feed/days), rebuilt after each gather pass:
// - data/feed/id-map/<0-f>.json: story id → archive day, split by the first hex digit of the id's hash (ids are "f" + 10 hex digits, so f3a… goes to 3.json), so the page finds the
//   day of any story (an old #read-<id> link) with one request;
// - data/feed/search/YYYY-MM.json + search/index.json: id, title (original and English), day, source, DoPs and type
//   of every story, by month, for searching the whole archive.
// Files are only rewritten when their content changes.
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FEED = path.join(ROOT, "data", "feed");

async function writeIfChanged(file, obj) {
  const text = JSON.stringify(obj) + "\n";
  try { if ((await fs.readFile(file, "utf8")) === text) return false; } catch {}
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, text);
  return true;
}

// Shard of a story id: the digit after the "f" prefix; anything else goes to _.json
export const shardOf = (id) => (/^f[0-9a-f]{10}$/i.test(id) ? id[1].toLowerCase() : "_");

export async function buildIndexes() {
  const days = (await fs.readdir(path.join(FEED, "days")).catch(() => [])).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
  const ids = {}, months = {};
  for (const f of days) {
    const day = f.slice(0, 10);
    let list;
    try { list = JSON.parse(await fs.readFile(path.join(FEED, "days", f), "utf8")); } catch { console.warn("Indexes: could not read " + f); continue; }
    if (!Array.isArray(list)) continue;
    for (const x of list) {
      if (!x || typeof x.id !== "string") continue;
      ids[x.id] ||= day; // a story stays in the first day it was filed under
      const m = (months[day.slice(0, 7)] ||= new Map());
      if (m.has(x.id)) continue;
      const e = { id: x.id, t: x.t || "", d: day, s: x.s || x.d || "", k: x.k || "News" };
      if (x.te && x.te !== x.t) e.te = x.te;
      if (Array.isArray(x.n) && x.n.length) e.n = x.n;
      m.set(x.id, e);
    }
  }
  let changed = 0;
  const shards = {};
  for (const [id, day] of Object.entries(ids)) {
    const k = shardOf(id);
    (shards[k] ||= {})[id] = day;
  }
  for (const k of "0123456789abcdef_".split("")) {
    if (k === "_" && !shards._) continue;
    if (await writeIfChanged(path.join(FEED, "id-map", k + ".json"), shards[k] || {})) changed++;
  }
  const list = [];
  for (const [mo, m] of Object.entries(months).sort()) {
    if (await writeIfChanged(path.join(FEED, "search", mo + ".json"), [...m.values()])) changed++;
    list.push([mo, m.size]);
  }
  if (await writeIfChanged(path.join(FEED, "search", "index.json"), { months: list.reverse(), total: Object.keys(ids).length })) changed++;
  console.log(`Indexes: ${Object.keys(ids).length} stories in ${days.length} days, ${list.length} months, ${changed} files updated.`);
  return { stories: Object.keys(ids).length, changed };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await buildIndexes();
