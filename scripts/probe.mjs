// Temporary: check festival parsing on real Wikipedia pages. Delete after use.
import { refreshFestivals } from "./festivals.mjs";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const BOT = "DoPGazette/1.0 (https://github.com/ngnmphuc/dop-gazette)";
async function get(url, ua = BOT) {
  try { const r = await fetch(url, { headers: { "User-Agent": ua }, signal: AbortSignal.timeout(20000) }); return { s: r.status, t: await r.text() }; } catch (e) { return { s: 0, t: String(e.message || e) }; }
}
const out = await refreshFestivals();
for (const e of out.festivals) {
  console.log(`\n### ${e.edition} [${e.status}] ${e.start}→${e.end} site=${e.site}`);
  for (const f of e.films.slice(0, 40)) console.log(`  - ${f.t}${f.o ? " / " + f.o : ""} | dir: ${f.dir.join(", ")} | DoP: ${f.dop.join(", ") || "—"} | ${f.c} | won: ${f.won.join("; ")}${f.sec ? " | " + f.sec : ""}${f.wp ? "" : " | (no article)"}`);
  if (e.cine.length) console.log("  cine:", JSON.stringify(e.cine));
  console.log("  winners:", e.winners.map((w) => w.a + " → " + w.films.join("/") + (w.who ? " (" + w.who + ")" : "")).join(" | "));
}
console.log("\n=== Search candidates ===");
for (const [host, q] of [["en", 'intitle:"Marrakech International Film Festival"'], ["en", 'intitle:"Red Sea International Film Festival"'], ["en", 'intitle:"Tallinn Black Nights"'], ["en", "intitle:Camerimage"], ["pl", "intitle:Camerimage"], ["en", 'intitle:"Cairo International Film Festival"'], ["en", 'intitle:"International Film Festival of India"'], ["en", 'intitle:"Golden Horse Awards"']]) {
  const r = await get(`https://${host}.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=12&srsort=create_timestamp_desc&srsearch=${encodeURIComponent(q)}`);
  try { console.log(host, q, "→", JSON.parse(r.t).query.search.map((x) => x.title).join(" | ")); } catch { console.log(host, q, r.s); }
}
for (const [host, t] of [["en", "2025 Red Sea International Film Festival"], ["en", "5th Red Sea International Film Festival"], ["en", "22nd Marrakech International Film Festival"], ["en", "2025 Marrakech International Film Festival"], ["en", "29th Tallinn Black Nights Film Festival"], ["pl", "Camerimage 2025"], ["pl", "Camerimage 2026"], ["en", "2026 Camerimage"]]) {
  const r = await get(`https://${host}.wikipedia.org/w/api.php?action=parse&prop=sections&format=json&formatversion=2&redirects=1&page=${encodeURIComponent(t)}`);
  try { const j = JSON.parse(r.t); console.log("•", host, t, "→", j.parse ? j.parse.title + " | " + j.parse.sections.map((s) => s.index + ":" + s.line.replace(/<[^>]+>/g, "")).join(" | ").slice(0, 600) : JSON.stringify(j.error).slice(0, 80)); } catch { console.log(host, t, r.s); }
}
console.log("\n=== camerimage.pl ===");
{
  const r = await get("https://camerimage.pl/en/", UA);
  const links = [...new Set([...r.t.matchAll(/href=["']((?:https:\/\/camerimage\.pl)?\/en\/[^"'#?]*)["']/gi)].map((m) => m[1]))];
  console.log(r.s, links.length, links.slice(0, 80).join(" "));
}
