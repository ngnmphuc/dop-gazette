#!/usr/bin/env node
// Isolated Cinemateca source audit. Never writes production data or the data branch.
const fixtures = [
  { slug: "dune-part-two", title: "Dune: Part Two", year: 2024 },
  { slug: "finally-dawn", title: "Finally Dawn", year: 2024 },
  { slug: "pegasus-2", title: "Pegasus 2", year: 2024 },
  { slug: "spaceman", title: "Spaceman", year: 2024 },
];
const clean = (s) => String(s || "")
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
  .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
  .replace(/<[^>]+>/g, " ")
  .replace(/&nbsp;|&#160;/gi, " ")
  .replace(/&amp;/gi, "&").replace(/&quot;/gi, '"')
  .replace(/&#39;|&apos;/gi, "'").replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/\s+/g, " ").trim();

function extractTechnical(html) {
  const text = clean(html);
  const start = text.search(/\bTechnical\b/i);
  if (start < 0) return { found: false, text: "" };
  const tail = text.slice(start + "Technical".length);
  const end = tail.search(/\bFilming Locations\b/i);
  const section = (end >= 0 ? tail.slice(0, end) : tail.slice(0, 5000)).trim();
  return { found: /\bCameras\b/i.test(section), text: section.slice(0, 4000) };
}

const rows = [];
for (const film of fixtures) {
  const url = `https://cinemateca.co/movie/${film.slug}`;
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "DoPGazette-SourceAudit/1.0 (+https://github.com/ngnmphuc/dop-gazette)", "Accept": "text/html" },
      signal: AbortSignal.timeout(20000),
    });
    const html = await res.text();
    const technical = extractTechnical(html);
    rows.push({ ...film, status: res.status, bytes: html.length, technicalFound: technical.found, technical: technical.text, url });
  } catch (e) {
    rows.push({ ...film, status: "ERROR", error: String(e?.message || e), url });
  }
}
console.log(JSON.stringify({ source: "Cinemateca", checkedAt: new Date().toISOString(), productionWrites: false, rows }, null, 2));
if (rows.every(r => r.status !== 200)) process.exitCode = 1;
