// Lightweight JSON/URL hash cache for Gemini pipelines so daily runs only process deltas.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const DAY_MS = 86400000;

export function contentHash(input) {
  const s = typeof input === "string" ? input : JSON.stringify(input ?? "");
  return crypto.createHash("sha256").update(s).digest("hex").slice(0, 16);
}

export function loadAiCache(filePath) {
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
    if (raw && typeof raw === "object" && raw.entries && typeof raw.entries === "object") {
      return { v: Number(raw.v) || 1, updatedAt: raw.updatedAt || null, entries: raw.entries };
    }
  } catch {}
  return { v: 1, updatedAt: null, entries: {} };
}

export function cacheGet(cache, key, hash = "", { ttlDays = 180, now = Date.now() } = {}) {
  const entry = cache?.entries?.[key];
  if (!entry) return undefined;
  if (hash && entry.hash && entry.hash !== hash) return undefined;
  const age = now - Date.parse(entry.at || 0);
  if (Number.isFinite(age) && age > ttlDays * DAY_MS) return undefined;
  return entry.value;
}

export function cacheHas(cache, key, hash = "", opts = {}) {
  return cacheGet(cache, key, hash, opts) !== undefined;
}

export function cacheSet(cache, key, value, hash = "", now = Date.now()) {
  if (!cache.entries) cache.entries = {};
  cache.entries[key] = {
    ...(hash ? { hash } : {}),
    at: new Date(now).toISOString(),
    value,
  };
  return cache;
}

export function saveAiCache(filePath, cache, { maxEntries = 5000, ttlDays = 180, now = Date.now() } = {}) {
  const entries = cache?.entries || {};
  const fresh = Object.entries(entries)
    .filter(([, e]) => e && (!e.at || now - Date.parse(e.at) <= ttlDays * DAY_MS))
    .sort((a, b) => Date.parse(b[1].at || 0) - Date.parse(a[1].at || 0))
    .slice(0, maxEntries);
  const out = {
    v: 1,
    updatedAt: new Date(now).toISOString(),
    entries: Object.fromEntries(fresh),
  };
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = filePath + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(out) + "\n", "utf8");
  fs.renameSync(tmp, filePath);
  return out;
}

export function dopWordsArchivePath(dataDir) {
  return path.join(dataDir, "dop-words.json");
}
