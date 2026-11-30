// Cloudflare Pages Function (template): /s/<story id> → a small page with OpenGraph tags for link previews
// (Facebook, Zalo, Slack, X…), which then opens the story in the app at /#read-<id>.
// Copy to functions/s/[id].js at the root of the Pages project. See docs/cloudflare-og-migration.md.
const ID = /^f[0-9a-f]{10}$/i;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export async function onRequestGet({ params, request, env }) {
  const id = String(params.id || "");
  const site = new URL(request.url).origin;
  const app = `${site}/#read-${encodeURIComponent(id)}`;
  if (!ID.test(id)) return Response.redirect(`${site}/`, 302);
  // Same lookups as the app: id map shard (digit after the "f") → day file → story
  const asset = (p) => env.ASSETS.fetch(new URL(p, site)).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  let story = null;
  const map = await asset(`/data/feed/id-map/${id[1].toLowerCase()}.json`);
  const day = map && map[id];
  if (day && /^\d{4}-\d{2}-\d{2}$/.test(day)) story = ((await asset(`/data/feed/days/${day}.json`)) || []).find((x) => x && x.id === id) || null;
  if (!story) story = ((await asset("/data/feed/latest.json")) || []).find((x) => x && x.id === id) || null;
  const title = story ? story.te || story.t : "The DoP Gazette";
  const desc = story ? (story.xe || story.x || `${story.s || ""}`).slice(0, 280) : "Cinematography news from around the world.";
  const img = story && /^https:\/\//.test(story.i || "") ? story.i : `${site}/icons/icon-512.png`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>${esc(title)} · The DoP Gazette</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:site_name" content="The DoP Gazette">
<meta property="og:type" content="article">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${esc(img)}">
<meta property="og:url" content="${esc(`${site}/s/${id}`)}">
<meta name="twitter:card" content="summary_large_image">
<link rel="canonical" href="${esc(app)}">
<meta http-equiv="refresh" content="0;url=${esc(app)}">
</head><body><p><a href="${esc(app)}">${esc(title)}</a></p><script>location.replace(${JSON.stringify(app)})</script></body></html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=600" } });
}
