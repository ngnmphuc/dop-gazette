#!/usr/bin/env node
// Công cụ cho lần chạy bản tin của Claude (2 lần/ngày): chuẩn bị phạm vi, ghi kết quả đã xác minh vào data/.
//
//   node scripts/bulletin.mjs plan [--hours 36] [--limit 40]   In phạm vi lần này và ứng viên từ điểm tin.
//   node scripts/bulletin.mjs apply <file.json>                Kiểm tra rồi ghi bài, dự án, nhật ký… vào data/.
//   node scripts/bulletin.mjs check                            Kiểm tra toàn bộ dữ liệu.
//
// Định dạng file cho "apply": xem CLAUDE.md.
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { norm, canonUrl, readJSON, writeLines, writePretty } from "./lib/util.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const P = (...a) => path.join(ROOT, "data", ...a);
const FORMATS = ["Phỏng vấn", "Masterclass", "Podcast", "BTS", "Bài giảng", "Hội thảo", "Oral history", "Commentary", "Production notes", "Video", "Phân tích"];
const STATUSES = ["Mới công bố", "Tiền kỳ", "Đã lên lịch quay", "Đang quay", "Đã đóng máy", "Hậu kỳ", "Sắp phát hành", "Đang chiếu"];
const NOW = new Date();
const NOW_ISO = NOW.toISOString().replace(/\.\d{3}Z$/, "Z");

/** Slug theo quy ước bản tin: bỏ dấu, bỏ https:// và www., ký tự khác a-z0-9 thành "-", tối đa 120 ký tự. */
export function slugOf(s) {
  return norm(String(s || "").replace(/^https?:\/\//i, "").replace(/^www\./i, ""))
    .replace(/[^a-z0-9]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "")
    .slice(0, 120).replace(/-+$/, "");
}

function arg(name, def) {
  const i = process.argv.indexOf(name);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : def;
}

async function load() {
  return {
    arts: await readJSON(P("articles.json"), []),
    projs: await readJSON(P("projects.json"), []),
    runs: await readJSON(P("runs.json"), []),
    watch: await readJSON(P("watch.json"), {}),
    wl: await readJSON(P("watchlist.json"), { names: [], cursor: 0, perRun: 10 }),
    src: await readJSON(P("sources.json"), { items: [], discovered: [], cursor: 0, perRun: 5 }),
    meta: await readJSON(P("meta.json"), { config: {}, academy: {} }),
  };
}

async function writeWatchlist(wl) {
  const { names, ...head } = wl;
  await fs.writeFile(P("watchlist.json"), JSON.stringify(head).slice(0, -1) + ',"names":[\n' + names.map((n) => JSON.stringify(n)).join(",\n") + "\n]}\n");
}
async function writeSources(src) {
  const { items, discovered, ...head } = src;
  const block = (a) => "[\n" + a.map((n) => JSON.stringify(n)).join(",\n") + (a.length ? "\n" : "") + "]";
  await fs.writeFile(P("sources.json"), JSON.stringify(head).slice(0, -1) + ',"items":' + block(items) + ',"discovered":' + block(discovered || []) + "}\n");
}

function pick(arr, cursor, n) {
  const out = [];
  if (!arr.length) return { out, next: 0 };
  const c = ((cursor % arr.length) + arr.length) % arr.length;
  for (let k = 0; k < Math.min(n, arr.length); k++) out.push(arr[(c + k) % arr.length]);
  return { out, next: (c + out.length) % arr.length };
}

// ---------- plan ----------
async function plan() {
  const d = await load();
  const hours = Number(arg("--hours", 36));
  const limit = Number(arg("--limit", 40));
  const cfg = d.meta.config || {};
  const b = cfg.budget || {};
  const runId = "r" + NOW_ISO.slice(0, 16).replace(/[-:]/g, "").replace("T", "T") + "Z";
  const wlPick = pick(d.wl.names, d.wl.cursor || 0, d.wl.perRun || 10);
  const srcPick = pick(d.src.items, d.src.cursor || 0, d.src.perRun || 5);
  const ac = d.meta.academy || {};
  const years = [];
  for (let y = ac.nextYear ?? 2026, k = 0; k < (ac.perRun || 3) && y >= 1929; k++, y--) years.push(y);

  console.log(`runId gợi ý: ${runId}`);
  console.log(`Ngân sách: tìm ${b.searches ?? "?"}, mở trang ${b.fetches ?? "?"}, tối đa A ${b.maxA ?? "?"}, B ${b.maxB ?? "?"}`);
  console.log(`Đã có: ${d.arts.length} bài, ${d.projs.length} dự án, ${d.runs.length} lần chạy.`);
  console.log(`\nWatchlist lần này (cursor ${d.wl.cursor || 0} → ${wlPick.next}):`);
  for (const w of wlPick.out) {
    const c = d.watch[w.id] || {};
    console.log(`  - ${w.id} | ${w.name}${w.hints?.length ? " | tên khác: " + w.hints.join(", ") : ""}${c.lastCheckedAt ? " | rà lần cuối " + c.lastCheckedAt.slice(0, 10) : ""}`);
  }
  const acad = Object.entries(d.watch).filter(([, v]) => v.group === "academy").sort((a, b) => (a[1].lastCheckedAt || "") < (b[1].lastCheckedAt || "") ? -1 : 1)[0];
  if (acad) console.log(`  + Academy rà lâu nhất: ${acad[0]} | ${acad[1].name}`);
  console.log(`\nNguồn lần này (cursor ${d.src.cursor || 0} → ${srcPick.next}):`);
  for (const s of srcPick.out) console.log(`  - ${s.id} | ${s.name} | ${s.url}`);
  const disc = (d.src.discovered || []).slice().sort((a, b) => ((a.lastCheckedAt || "") < (b.lastCheckedAt || "") ? -1 : 1))[0];
  if (disc) console.log(`  + Nguồn tự tìm thấy rà lâu nhất: ${disc.id} | ${disc.name} | ${disc.url}`);
  console.log(`\nAcademy: đối chiếu lễ ${years.join(", ") || "(đã xong)"}`);

  // Nguồn mới bắt gặp bởi script gom tin, chưa có trong sources.json
  const known = new Set([...d.src.items, ...(d.src.discovered || [])].map((s) => (s.domain || "").replace(/^www\./, "")).filter(Boolean));
  const doms = await readJSON(P("feed", "domains.json"), { items: {} });
  const fresh = Object.entries(doms.items || {}).filter(([k]) => !known.has(k)).sort((a, b) => b[1].n - a[1].n).slice(0, 8);
  if (fresh.length) {
    console.log("\nTên miền script gom tin hay gặp, chưa có trong danh sách nguồn (xem xét thêm):");
    for (const [k, v] of fresh) console.log(`  - ${k} (${v.n} tin, ${(v.l || []).join("/")}) ví dụ: ${v.t || ""} ${v.u || ""}`);
  }

  // Ứng viên từ điểm tin
  const have = new Set([...d.arts.map((a) => canonUrl(a.url)), ...d.projs.map((p) => canonUrl(p.url))].filter(Boolean));
  const since = NOW.getTime() - hours * 3600000;
  const idx = await readJSON(P("feed", "index.json"), { days: [] });
  const pool = new Map();
  for (const x of await readJSON(P("feed", "latest.json"), [])) pool.set(x.id, x);
  for (const [day] of (idx.days || []).slice(0, Math.ceil(hours / 24) + 1)) for (const x of await readJSON(P("feed", "days", day + ".json"), [])) if (!pool.has(x.id)) pool.set(x.id, x);
  const batch = new Set(wlPick.out.map((w) => w.name));
  const cand = [...pool.values()]
    .filter((x) => Date.parse(x.at) >= since && !have.has(canonUrl(x.u)))
    .map((x) => {
      let s = x.sc || 0;
      if (x.f === "team-deakins") s += 10;
      if ((x.n || []).some((n) => batch.has(n))) s += 5;
      if (["Phỏng vấn", "Podcast", "Masterclass", "BTS"].includes(x.k)) s += 2;
      if (x.old) s -= 3;
      return { x, s };
    })
    .sort((a, b) => b.s - a.s || Date.parse(b.x.p || 0) - Date.parse(a.x.p || 0));
  const a = cand.filter((c) => c.x.k !== "Dự án phim").slice(0, limit);
  const bList = cand.filter((c) => c.x.k === "Dự án phim").slice(0, 12);
  const line = (c, i) => `  ${i + 1}. [${c.x.k}${c.x.du ? " " + c.x.du : ""}] ${c.x.t} — ${c.x.s || c.x.d} — ${c.x.p ? c.x.p.slice(0, 10) : "?"}${c.x.n ? " — " + c.x.n.join(", ") : ""}\n     ${c.x.u}${c.x.gn ? " (link qua Google News, cần tìm link gốc)" : ""}`;
  console.log(`\nỨng viên phần A từ điểm tin ${hours} giờ qua (chưa xác minh, chưa có trong bài): ${a.length}/${cand.length}`);
  a.forEach((c, i) => console.log(line(c, i)));
  if (bList.length) {
    console.log("\nỨng viên phần B (tin dự án):");
    bList.forEach((c, i) => console.log(line(c, i)));
  }
}

// ---------- apply ----------
function fail(msg) {
  console.error("LỖI: " + msg);
  process.exitCode = 1;
}

function checkArticle(a) {
  const errs = [];
  if (!a.title) errs.push("thiếu title");
  if (!/^https:\/\//.test(a.url || "")) errs.push("url phải bắt đầu bằng https://");
  if (!a.dop && !(a.dops || []).length) errs.push("thiếu dop/dops");
  if (!FORMATS.includes(a.format)) errs.push("format không hợp lệ: " + a.format);
  if (!Array.isArray(a.points) || !a.points.length) errs.push("thiếu points");
  if (!a.verify) errs.push("thiếu verify");
  if (a.kind && !["Trực tiếp", "Thứ cấp"].includes(a.kind)) errs.push("kind phải là Trực tiếp hoặc Thứ cấp");
  return errs;
}
function checkProject(p) {
  const errs = [];
  if (!p.title) errs.push("thiếu title");
  if (!p.dop && !(p.dops || []).length) errs.push("thiếu dop/dops");
  if (!STATUSES.includes(p.status)) errs.push("status không hợp lệ: " + p.status);
  if (p.url && !/^https:\/\//.test(p.url)) errs.push("url phải bắt đầu bằng https://");
  return errs;
}

async function apply(file) {
  if (!file) return fail("cần đường dẫn file JSON");
  const input = JSON.parse(await fs.readFile(file, "utf8"));
  const d = await load();
  const run = input.run || {};
  const runId = run.id || "r" + NOW_ISO.slice(0, 16).replace(/[-:]/g, "") + "Z";
  const mirror = path.join(path.dirname(path.resolve(file)), "mirror");
  const out = { a: [], b: [], skipped: [] };

  // Bài (phần A)
  const urls = new Map(d.arts.map((a) => [canonUrl(a.url), a.id]));
  const ids = new Set(d.arts.map((a) => a.id));
  let tick = 0;
  for (const raw of input.articles || []) {
    const a = { ...raw };
    a.id = a.id || slugOf(a.url);
    const errs = checkArticle(a);
    if (errs.length) {
      out.skipped.push(`bài "${a.title || a.url}": ${errs.join("; ")}`);
      continue;
    }
    const cu = canonUrl(a.url);
    if (a.status !== "revisit" && (ids.has(a.id) || urls.has(cu))) {
      out.skipped.push(`bài "${a.title}": đã có (${urls.get(cu) || a.id})`);
      continue;
    }
    if (ids.has(a.id)) a.id = a.id.slice(0, 116) + "-v2";
    if (!Array.isArray(a.dops) || !a.dops.length) a.dops = [String(a.dop || "").replace(/,\s*[A-Z]{2,5}\b.*$/, "")].filter(Boolean);
    a.addedAt = a.addedAt || new Date(NOW.getTime() + tick++ * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
    a.runId = runId;
    for (const k of ["voice", "country", "award", "work", "dek", "gear", "statusNote", "duration", "lang"]) if (a[k] == null) a[k] = "";
    a.topics = Array.isArray(a.topics) ? a.topics : [];
    a.status = a.status || "new";
    a.kind = a.kind || "Trực tiếp";
    d.arts.push(a);
    ids.add(a.id);
    urls.set(cu, a.id);
    out.a.push(a);
  }
  d.arts.sort((x, y) => (x.addedAt < y.addedAt ? 1 : x.addedAt > y.addedAt ? -1 : 0));

  // Dự án (phần B)
  for (const raw of input.projects || []) {
    const p = { ...raw };
    const errs = checkProject(p);
    if (errs.length) {
      out.skipped.push(`dự án "${p.title}": ${errs.join("; ")}`);
      continue;
    }
    if (!Array.isArray(p.dops) || !p.dops.length) p.dops = [String(p.dop || "").replace(/,\s*[A-Z]{2,5}\b.*$/, "")].filter(Boolean);
    p.id = p.id || slugOf(p.title + " " + (p.dops[0] || ""));
    const entry = { at: NOW_ISO, status: p.status, statusNote: p.statusNote || "", newsDate: p.newsDate || "", source: p.source || "", url: p.url || "" };
    const old = d.projs.find((x) => x.id === p.id);
    if (old) {
      if (old.status === p.status && (old.statusNote || "") === (p.statusNote || "")) {
        out.skipped.push(`dự án "${p.title}": trạng thái không đổi`);
        continue;
      }
      const hist = Array.isArray(old.history) ? old.history : [];
      Object.assign(old, p, { history: [...hist, entry], updatedAt: NOW_ISO, runId, addedAt: old.addedAt });
      out.b.push(old);
    } else {
      p.history = [entry];
      p.addedAt = NOW_ISO;
      p.updatedAt = NOW_ISO;
      p.runId = runId;
      d.projs.push(p);
      out.b.push(p);
    }
  }
  d.projs.sort((x, y) => (x.updatedAt < y.updatedAt ? 1 : -1));

  // Trạng thái rà từng người
  for (const [id, v] of Object.entries(input.watch || {})) {
    const cur = d.watch[id] || { key: id };
    d.watch[id] = { ...cur, ...v, key: id, lastCheckedAt: NOW_ISO, lastRunId: runId };
    if (!d.watch[id].group) d.watch[id].group = d.wl.names.some((n) => n.id === id) ? "watchlist" : "academy";
  }

  // Nguồn
  let newSources = 0;
  const all = () => [...d.src.items, ...(d.src.discovered ||= [])];
  for (const s of input.sources?.add || []) {
    if (!s.name || !/^https:\/\//.test(s.url || "")) {
      out.skipped.push(`nguồn "${s.name || s.url}": thiếu tên hoặc url https`);
      continue;
    }
    const id = s.id || slugOf(s.domain || s.url);
    if (all().some((x) => x.id === id || (s.domain && x.domain === s.domain))) {
      out.skipped.push(`nguồn "${s.name}": đã có`);
      continue;
    }
    d.src.discovered.push({ id, name: s.name, url: s.url, domain: s.domain || "", type: s.type || "", region: s.region || "", lang: s.lang || "", note: s.note || "", discoveredAt: NOW_ISO, lastCheckedAt: NOW_ISO });
    newSources++;
  }
  for (const id of input.sources?.checked || []) {
    const s = all().find((x) => x.id === id);
    if (s) s.lastCheckedAt = NOW_ISO;
  }

  // Con trỏ xoay vòng, Academy
  if (Number.isInteger(input.cursors?.watchlist)) d.wl.cursor = input.cursors.watchlist % Math.max(1, d.wl.names.length);
  if (Number.isInteger(input.cursors?.sources)) d.src.cursor = input.cursors.sources % Math.max(1, d.src.items.length);
  if (Number.isInteger(input.academy?.nextYear)) d.meta.academy = { ...(d.meta.academy || {}), nextYear: input.academy.nextYear };

  // Nhật ký lần chạy
  const r = {
    id: runId,
    at: run.at || NOW_ISO,
    finishedAt: NOW_ISO,
    state: run.state || "done",
    kind: run.kind || "scheduled",
    a: out.a.length,
    b: out.b.length,
    newSources,
    scope: run.scope || {},
    note: run.note || "",
  };
  d.runs = [r, ...d.runs.filter((x) => x.id !== runId)];

  if (process.exitCode) return;
  await writeLines(P("articles.json"), d.arts);
  await writeLines(P("projects.json"), d.projs);
  await writeLines(P("runs.json"), d.runs);
  await writePretty(P("watch.json"), d.watch);
  await writeWatchlist(d.wl);
  await writeSources(d.src);
  await writePretty(P("meta.json"), d.meta);
  await writePretty(P("status.json"), { updatedAt: NOW_ISO, articles: d.arts.length, projects: d.projs.length, lastRun: runId });

  // Bản sao cho database của trang artifact cũ (tuỳ chọn)
  await fs.mkdir(path.join(mirror, "articles"), { recursive: true });
  await fs.mkdir(path.join(mirror, "projects"), { recursive: true });
  await fs.mkdir(path.join(mirror, "runs"), { recursive: true });
  for (const a of out.a) {
    const { id, ...doc } = a;
    await fs.writeFile(path.join(mirror, "articles", id + ".json"), JSON.stringify(doc));
  }
  for (const p of out.b) {
    const { id, ...doc } = p;
    await fs.writeFile(path.join(mirror, "projects", id + ".json"), JSON.stringify(doc));
  }
  const { id: rid, ...rdoc } = r;
  await fs.writeFile(path.join(mirror, "runs", rid + ".json"), JSON.stringify(rdoc));

  console.log(`Đã ghi: ${out.a.length} bài, ${out.b.length} dự án, ${newSources} nguồn mới, run ${runId}.`);
  for (const a of out.a) console.log(`  A: ${a.title} — ${a.dop} — ${a.url}`);
  for (const p of out.b) console.log(`  B: ${p.title} — ${p.status} — ${p.url || ""}`);
  if (out.skipped.length) console.log("Bỏ qua:\n  " + out.skipped.join("\n  "));
  console.log(`Bản sao cho trang artifact: ${mirror}`);
}

// ---------- check ----------
async function check() {
  const d = await load();
  let bad = 0;
  const seen = new Map();
  for (const a of d.arts) {
    const e = checkArticle(a);
    if (!a.id) e.push("thiếu id");
    const cu = canonUrl(a.url);
    if (seen.has(cu) && a.status !== "revisit") e.push("trùng url với " + seen.get(cu));
    seen.set(cu, a.id);
    if (e.length) {
      bad++;
      console.log(`Bài ${a.id}: ${e.join("; ")}`);
    }
  }
  const pids = new Set();
  for (const p of d.projs) {
    const e = checkProject(p);
    if (pids.has(p.id)) e.push("trùng id");
    pids.add(p.id);
    if (e.length) {
      bad++;
      console.log(`Dự án ${p.id}: ${e.join("; ")}`);
    }
  }
  for (const f of ["feed/index.json", "feed/latest.json", "feed/state.json"]) {
    try {
      JSON.parse(await fs.readFile(P(f), "utf8"));
    } catch (e) {
      bad++;
      console.log(`${f}: không đọc được (${e.message})`);
    }
  }
  console.log(bad ? `Có ${bad} lỗi.` : `Dữ liệu ổn: ${d.arts.length} bài, ${d.projs.length} dự án, ${d.runs.length} lần chạy, watchlist ${d.wl.names.length} người, ${d.src.items.length + (d.src.discovered || []).length} nguồn.`);
  if (bad) process.exitCode = 1;
}

const cmd = process.argv[2];
if (cmd === "plan") await plan();
else if (cmd === "apply") await apply(process.argv[3]);
else if (cmd === "check") await check();
else console.log("Dùng: node scripts/bulletin.mjs plan | apply <file.json> | check");
