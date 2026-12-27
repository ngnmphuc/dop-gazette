// Large podcast feeds (25 Dec 2026). The feed of The Next Best Picture Podcast is about 20 MB with 2,900 episodes: it
// is read as a stream, one <item> at a time, and never held in memory whole; the reading stops at a number of episodes,
// of bytes, or at a time limit. Also the rules for which episodes belong to a cinematographer. Tested by tests/test-podfeed.mjs.
import { norm, decodeEntities, stripHtml } from "./util.mjs";

const pick = (b, tag) => { const m = new RegExp("<" + tag + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + tag + ">", "i").exec(b); return m ? m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").trim() : ""; };
export function episode(b) {
  const text = (s) => stripHtml(decodeEntities(s)).replace(/\s+/g, " ").trim(), link = decodeEntities(pick(b, "link"));
  const enc = /<enclosure\b[^>]*\burl\s*=\s*["']([^"']+)["']/i.exec(b), t = Date.parse(pick(b, "pubDate"));
  const tr = /<podcast:transcript\b[^>]*\burl\s*=\s*["']([^"']+)["']/i.exec(b);
  const out = { t: text(pick(b, "title")), u: /^https?:/i.test(link) ? link : "", au: enc ? decodeEntities(enc[1]) : "", guid: text(pick(b, "guid")), p: Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : "", x: text((pick(b, "description") || pick(b, "itunes:summary")).slice(0, 6000)).slice(0, 2500) };
  if (tr && /^https?:/i.test(tr[1])) out.transcriptUrl = decodeEntities(tr[1]);
  return out;
}
/** Reads a web stream (Response.body) and hands each finished <item> to `each`; `each` returning false stops it.
 *  → {items, bytes, cut}: cut says which limit ended the reading ("" = the feed's end). */
export async function readItems(body, each, { maxItems = 5000, maxBytes = 40e6 } = {}) {
  const dec = new TextDecoder(), rd = body.getReader();
  let buf = "", items = 0, bytes = 0, cut = "", peak = 0;
  try {
    for (;;) {
      const { done, value } = await rd.read();
      if (value) { bytes += value.length; buf += dec.decode(value, { stream: true }); }
      peak = Math.max(peak, buf.length);
      for (let e; !cut && (e = buf.indexOf("</item>")) > -1; ) {
        const s = buf.search(/<item[\s>]/), b = s > -1 && s < e ? buf.slice(s, e + 7) : "";
        buf = buf.slice(e + 7);
        if (!b) continue;
        items++;
        if (each(b) === false) cut = "stopped"; else if (items >= maxItems) cut = "episodes";
      }
      // What stands before the next item (the show's own header, spaces) is of no use
      if (buf.length > 3e6 && buf.search(/<item[\s>]/) < 0) buf = buf.slice(-200);
      if (!cut && bytes >= maxBytes) cut = "bytes";
      if (done || cut) break;
    }
  } finally { if (cut) rd.cancel().catch(() => {}); }
  return { items, bytes, cut, peak };
}
/** The first `n` items of a feed as a short, well-formed feed text (what the gather reads: the newest episodes) */
export async function feedHead(body, n) {
  const keep = [];
  const r = await readItems(body, (b) => { keep.push(b); }, { maxItems: n });
  return { text: keep.length ? `<?xml version="1.0"?><rss version="2.0"><channel>${keep.join("")}</channel></rss>` : "", ...r };
}

const ROLE = "(?:cinematographers?|directors? of photography|dops?|dps?)";
// The hosts talk about them ("the trio discuss the work of cinematographer Roger Deakins"): the name stands after what
// is discussed, with no word that brings a guest in between
const SUBJECT = (f, n) => {
  const before = f.slice(0, f.indexOf(" " + n + " ") + 1), last = (re) => { let i = -1, m; while ((m = re.exec(before))) i = m.index; return i; };
  const about = last(/ (?:discuss(?:es|ed|ing)?|about|(?:work|films?|movies|career|filmography|images|genius) (?:of|by)|rank(?:s|ing)?|celebrat(?:e|es|ing)|shot by|lensed by|photographed by|break(?:s|ing)? down) /g);
  return about > -1 && last(/ (?:with|joined by|interview(?:s|ed|ing)?|guests?|joins|speak(?:s|ing)? to|talk(?:s|ing)? to|spoke to|welcomes?) /g) < about;
};
const WITH = /\b(?:interviews?|interviewed|joined by|joins|in conversation|conversation with|talks? (?:with|to|about)|spoke|speaks?|speak with|sits? down|chats?|discuss(?:es|ed)?|kind enough|guests?)\b/i;
/** A cinematography episode of a general film podcast: the headline says it, or the notes present a guest cinematographer */
export function cineEpisode(e) {
  const t = String(e.t || e.title || ""), x = String(e.x || e.desc || "");
  if (/cinematograph|director of photography|\bDo?P\b/i.test(t)) return true;
  return x.split(/(?<=[.!?])\s+(?=[A-Z“"])/).some((s) => new RegExp("\\b" + ROLE + "\\s+\\p{Lu}\\p{L}+", "iu").test(s) && new RegExp("\\b(?:[Cc]inematographer|[Dd]irector of [Pp]hotography|D[Oo]?P)s?\\s+\\p{Lu}", "u").test(s) && WITH.test(s));
}
/** Is this cinematographer the guest of the episode? The full name (two words at least) must stand beside the job or
 *  beside "interview / with / joined by". A film talk that only praises the photography is not theirs. */
export function guestDop(e, name) {
  const n = norm(name).replace(/[^\p{L}\p{N}]+/gu, " ").trim(); if (!n.includes(" ")) return false;
  const flat = (s) => " " + norm(s).replace(/[’']s\b/g, " s ").replace(/[^\p{L}\p{N}]+/gu, " ").trim() + " ";
  const t = flat(e.t), role = new RegExp(" " + ROLE + "(?: \\p{L}+){0,8} " + n + " ", "u"), after = new RegExp(" " + n + " (?:asc|bsc|afc|csc|acs|aec|cinematographer|dp|dop|director of photography) ", "u");
  if (t.includes(" " + n + " ") && !t.includes(" " + n + " s ") && (role.test(t) || after.test(t) || new RegExp(" (?:interview|conversation|talks?|q a|with|featuring|feat) (?:\\p{L}+ ){0,8}" + n + " ", "u").test(t))) return true;
  return String(e.x || "").split(/(?<=[.!?])\s+(?=[A-Z“"])/).some((s) => { const f = flat(s); return f.includes(" " + n + " ") && !f.includes(" " + n + " s ") && (role.test(f) || after.test(f)) && WITH.test(s) && !SUBJECT(f, n); });
}
/** One address per episode: no tracking, no trailing slash, https */
export function canon(u) {
  try { const x = new URL(u); x.protocol = "https:"; x.hash = ""; for (const k of [...x.searchParams.keys()]) if (/^utm_|^uo$|^rss_browser$|^ref$/.test(k)) x.searchParams.delete(k); return (x.host.replace(/^www\./, "") + x.pathname).replace(/\/+$/, "") + (x.searchParams.toString() ? "?" + x.searchParams : ""); } catch { return String(u || ""); }
}
