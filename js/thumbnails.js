// Shared by RSS ingestion and the browser, including items already archived.
function genericArt(path) {
  return /\/(?:lwl-social-v\d+|wp_logo_200x200|logo-latam-fb|logo|favicon|placeholder|default[-_]image|no[-_]image)\.[a-z0-9]+(?:[?#]|$)|\/logos\//i.test(path);
}

function storyImage(value, base) {
  if (!value) return "";
  try {
    const url = new URL(value, base);
    if (!/^https?:$/.test(url.protocol) || genericArt(url.pathname)) return "";
    url.protocol = "https:";
    return url.href;
  } catch { return ""; }
}

// A duplicate cluster may contain several films. Only reuse an identical headline.
function storyImages(x, primary, related) {
  const images = new Set();
  function add(item, src) {
    const u = storyImage(src, item.u);
    if (u) images.add(u);
  }
  add(x, primary);
  const title = String(x.t || "").trim().toLowerCase();
  if (x.m === "t" && title.length >= 24) {
    for (const y of related) {
      if (y && y.m === "t" && String(y.t || "").trim().toLowerCase() === title) add(y, y.i);
      if (images.size >= 3) break;
    }
  }
  return [...images];
}
export { genericArt, storyImage, storyImages };
