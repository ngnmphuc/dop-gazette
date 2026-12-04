// Finds the Wikipedia page names of festival or award editions (to set "title" in config/festivals.json):
//   node scripts/wiki-find.mjs "Gotham Awards 2025" "British Independent Film Awards 2025"
// Prints the top search results for each query, with each page's section headings.
const UA = "DoPGazette/1.0 (https://github.com/ngnmphuc/dop-gazette)";
const api = (q) => fetch("https://en.wikipedia.org/w/api.php?format=json&formatversion=2&" + q, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20000) }).then((r) => r.json());
for (const q of process.argv.slice(2)) {
  const s = await api("action=query&list=search&srlimit=5&srsearch=" + encodeURIComponent(q));
  console.log(`## ${q}`);
  for (const hit of s.query?.search || []) {
    const p = await api("action=parse&prop=sections&page=" + encodeURIComponent(hit.title));
    const secs = (p.parse?.sections || []).map((x) => x.line.replace(/<[^>]+>/g, "")).slice(0, 25).join(" | ");
    console.log(`- ${hit.title}\n    sections: ${secs}`);
  }
}
