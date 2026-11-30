// Temporary: inspect festival pages that did not parse. Delete after use.
import { clean, parseTable, tableGrid, filmsFromTable } from "./lib/wikitext.mjs";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const BOT = "DoPGazette/1.0 (https://github.com/ngnmphuc/dop-gazette)";
async function get(url, ua = BOT) {
  try { const r = await fetch(url, { headers: { "User-Agent": ua }, signal: AbortSignal.timeout(20000) }); return { s: r.status, t: await r.text() }; } catch (e) { return { s: 0, t: String(e.message || e) }; }
}
async function page(t) {
  const r = await get(`https://en.wikipedia.org/w/api.php?action=parse&prop=wikitext|sections&format=json&formatversion=2&redirects=1&page=${encodeURIComponent(t)}`);
  try { return JSON.parse(r.t).parse || null; } catch { return null; }
}
function sectionsOf(p) {
  const buf = Buffer.from(p.wikitext, "utf8");
  const secs = p.sections.filter((s) => typeof s.byteoffset === "number").map((s) => ({ level: +s.level, name: clean(s.line), at: s.byteoffset }));
  const text = (i) => { let end = buf.length; for (let k = i + 1; k < secs.length; k++) { end = secs[k].at; break; } return buf.subarray(secs[i].at, end).toString("utf8"); };
  return { secs, text, buf };
}
const look = ["2026 Cannes Film Festival", "55th International Film Festival Rotterdam", "60th Karlovy Vary International Film Festival", "39th Tokyo International Film Festival", "31st Busan International Film Festival", "2026 Toronto International Film Festival", "2025 Red Sea International Film Festival", "33rd International Film Festival of the Art of Cinematography Camerimage", "56th International Film Festival of India"];
for (const t of look) {
  const p = await page(t);
  if (!p) { console.log("\n##", t, "→ missing"); continue; }
  const { secs, text } = sectionsOf(p);
  console.log("\n##", p.title, "|", secs.map((s, i) => i + ":" + "=".repeat(s.level - 1) + s.name).join(" | "));
  const intro = Buffer.from(p.wikitext, "utf8").subarray(0, secs[0]?.at || 3000).toString("utf8");
  console.log("  infobox dates:", (intro.match(/\|\s*[a-z_ ]*dates?\s*=[^\n]*/gi) || []).join(" ¶ ").slice(0, 300));
  secs.forEach((s, i) => {
    if (!/competition|platform|crystal globe|tiger|selection|new currents|^films$|features/i.test(s.name)) return;
    const tx = text(i);
    const films = filmsFromTable(tx);
    console.log(`  [${i}] ${s.name}: ${tx.length} chars, table films=${films.length}`);
    console.log(tx.split("\n").slice(0, 16).map((l) => "    | " + l.slice(0, 220)).join("\n"));
  });
}
console.log("\n=== Junk rows ===");
for (const [t, secName] of [["83rd Venice International Film Festival", /^In Competition/], ["76th Berlin International Film Festival", /^Main Competition$/], ["74th San Sebastián International Film Festival", /^In competition$/], ["2026 Sundance Film Festival", /^World Cinema Dramatic Competition$/]]) {
  const p = await page(t);
  if (!p) continue;
  const { secs, text } = sectionsOf(p);
  for (let i = 0; i < secs.length; i++) {
    if (!secName.test(secs[i].name)) continue;
    const rows = parseTable(text(i));
    if (!rows || rows.length < 3) continue;
    const g = tableGrid(rows);
    console.log("##", t, secs[i].name, "header:", JSON.stringify(g.header));
    rows.forEach((r, k) => {
      const raw = r.cells.map((c) => c.text).join(" ‖ ");
      if (/\[\[|colspan|rowspan|^\s*$/i.test(r.cells.map((c) => clean(c.text)).join("|")) || /colspan|rowspan/.test(r.cells.map((c) => c.attrs).join(" ")) || k > rows.length - 3) console.log(`  row ${k} attrs=${r.attrs} :: ` + r.cells.map((c) => `{${c.attrs}}${c.text}`).join(" ‖ ").slice(0, 400));
    });
    const lines = text(i).split("\n");
    const bad = lines.findIndex((l) => /Woman Unknown|Moshe|colspan/i.test(l));
    if (bad > -1) console.log(lines.slice(Math.max(0, bad - 3), bad + 4).map((l) => "    > " + l.slice(0, 300)).join("\n"));
    break;
  }
}
console.log("\n=== camerimage.pl ===");
for (const u of ["https://camerimage.pl/en/competition-sections", "https://camerimage.pl/en/movies", "https://camerimage.pl/en/news/toruncamerimage-2026-awards"]) {
  const r = await get(u, UA);
  const links = [...new Set([...r.t.matchAll(/href=["']((?:https:\/\/camerimage\.pl)?\/en\/[^"'#?]*)["']/gi)].map((m) => m[1]))];
  const body = r.t.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  console.log("\n#", u, r.s, r.t.length, "links:", links.filter((l) => !/news\/|o-nas|privacy|partners|contact|accessibility/.test(l)).slice(0, 60).join(" "));
  const i = body.search(/Golden Frog|Main Competition|Złota Żaba/i);
  console.log("  text:", body.slice(Math.max(0, i - 200), i + 2500));
}
