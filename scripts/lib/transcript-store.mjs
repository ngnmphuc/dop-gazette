import fs from "node:fs";
import path from "node:path";
import { contentHash } from "./ai-cache.mjs";

export function safeFileId(id) {
  const clean = String(id || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
  return clean || contentHash(String(id || Math.random()));
}

function seconds(value) {
  const clock = String(value ?? "").trim();
  return /^\d+(?::\d{1,2}){0,2}$/.test(clock)
    ? clock.split(":").reduce((total, n) => total * 60 + Number(n), 0) : 0;
}

// Conservative screening, not proof of completeness. A human can verify a
// montage with very little speech against the full recording.
export function transcriptIssue(text, item = {}, record = {}) {
  if (typeof text !== "string" || !text.trim()) return "empty";
  if (record.verification?.fullAudioChecked === true) return "";
  const spoken = text.replace(/\[[^\]]*\]|\([^)]*\)|Speaker \d+:/gi, " ").replace(/\s+/g, " ").trim();
  if (spoken.length < 200 || !/\p{L}/u.test(spoken)) return "little_speech";
  const duration = seconds(item.durationSeconds || item.du || item.duration || record.durationSeconds);
  if (duration >= 60 && spoken.length < duration * 2) return "sparse";
  const cues = [...text.matchAll(/\[(\d{1,2}:\d\d(?::\d\d)?)\]/g)];
  if (duration && cues.length > 1 && seconds(cues.at(-1)[1]) + 60 < duration * 0.7) return "early_end";
  return "";
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = file + "." + process.pid + ".tmp";
  fs.writeFileSync(temp, JSON.stringify(value, null, 2) + "\n");
  fs.renameSync(temp, file);
}

// Recover file-first writes even if the item has rotated out of the feed.
// Never use a sanitized filename alone as evidence of media identity.
export function openTranscriptStore(dir, { dry = false, at = new Date().toISOString(), excluded = () => false, sources = new Map() } = {}) {
  const index = path.join(dir, "media-summaries.json");
  const folder = path.join(dir, "media-transcripts");
  const store = fs.existsSync(index) ? JSON.parse(fs.readFileSync(index, "utf8")) : { v: 1, items: {} };
  if (!store?.items || Array.isArray(store.items) || typeof store.items !== "object") throw Error("Invalid media index");
  const records = new Map(), names = new Map();
  let dirty = false;
  function flush(force = false) {
    if ((!dirty && !force) || dry) return;
    store.updatedAt = at;
    writeJson(index, store);
    dirty = false;
  }
  function update(id, fields) {
    const old = store.items[id];
    if (old && Object.entries(fields).every(([key, value]) => old[key] === value)) return;
    store.items[id] = { at, ...old, ...fields };
    dirty = true;
  }
  function check(id, u, tid) {
    const old = store.items[id];
    if (!id || !u || Object.hasOwn(Object.prototype, id) || safeFileId(id) !== tid ||
        (old?.u && old.u !== u) || (names.has(tid) && (names.get(tid).u !== u || names.get(tid).id !== id)))
      throw Error("Transcript identity mismatch: " + tid);
  }
  function link(tr) {
    const { id, u } = tr, tid = safeFileId(id);
    const issue = transcriptIssue(tr.text, sources.get(u), tr);
    names.set(tid, tr);
    if (!issue) records.set(id, tr);
    // A summary based on a rejected fragment must not reappear after recovery.
    const stale = !issue && store.items[id]?.transcriptStatus === "needs_review" &&
      store.items[id]?.summarySource === "transcript";
    update(id, { ...(stale ? { keyPoints: [], tldr: "", gearMentioned: [] } : {}), u, hasTranscript: true, transcriptId: tid,
      ...(issue ? { transcriptStatus: "needs_review" } :
        store.items[id]?.transcriptStatus ? { transcriptStatus: "ready" } : {}) });
  }
  for (const name of fs.existsSync(folder) ? fs.readdirSync(folder) : []) {
    if (!name.endsWith(".json")) continue;
    let tr;
    try { tr = JSON.parse(fs.readFileSync(path.join(folder, name), "utf8")); }
    catch (err) {
      if (!(err instanceof SyntaxError)) throw err;
      console.warn("Unreadable transcript:", name);
      continue;
    }
    const tid = name.slice(0, -5);
    check(tr?.id, tr?.u, tid);
    names.set(tid, tr);
    if (!excluded(tr)) link(tr);
  }
  for (const [id, old] of Object.entries(store.items)) {
    if (old.hasTranscript && !names.has(safeFileId(id)))
      update(id, { hasTranscript: false, transcriptStatus: "missing" });
  }
  flush();
  function get(item) {
    const tr = records.get(item.id);
    if (tr && tr.u !== item.u) throw Error("Transcript identity mismatch: " + item.id);
    return tr;
  }
  function save(item, text, source) {
    if (transcriptIssue(text, item)) return false;
    if (get(item)) return true;
    const { id, u, t = "", s = "" } = item, tid = safeFileId(id);
    check(id, u, tid);
    const tr = { id, u, t, s, source, text, at };
    if (!dry) writeJson(path.join(folder, tid + ".json"), tr);
    link(tr);
    flush();
    return true;
  }
  return { store, get, save, update, flush };
}
