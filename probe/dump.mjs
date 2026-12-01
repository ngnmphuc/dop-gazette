import { pageLines } from "../scripts/lib/live-match.mjs";
const urls = process.argv.slice(2);
for (const u of urls) {
  let text = "";
  let r = await fetch(u, { headers: { "User-Agent": "Mozilla/5.0 Chrome/124" } }).catch(() => null);
  let lines = r && r.ok ? pageLines(await r.text()) : [];
  let via = "direct " + (r ? r.status : "err");
  if (lines.length < 40) { const j = await fetch("https://r.jina.ai/" + u, { headers: { "X-Return-Format": "html" } }); lines = pageLines(await j.text()); via = "reader " + j.status; await new Promise((s) => setTimeout(s, 3500)); }
  console.log("PAGE", u, via, lines.length, "lines");
  const i = lines.findIndex((l) => /cinematograph|photograph|camera|best director|meilleure realisation|meilleur film/.test(l));
  lines.slice(Math.max(0, i - 12), i + 30).forEach((l) => console.log("  L", l.slice(0, 140)));
}
