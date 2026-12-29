// Zero-request RSS/Atom content extraction. Preserve links and quoted/source signals before HTML is stripped.
import { gamblingLink } from "./news-policy.mjs";
const TRACKING = /^(utm_[a-z0-9_]+|fbclid|gclid|mc_[a-z]+|ref|ref_src|campaign|source)$/i;
const SOCIAL_HOST = /(^|\.)(facebook|instagram|x|twitter|tiktok|threads|pinterest|linkedin)\.com$/i;
const SHARE_PATH = /\/(?:share|sharing|intent|newsletter|subscribe|signup)(?:\/|$)/i;
const IMAGE_URL = /\.(?:avif|gif|jpe?g|png|webp|svg)(?:$|\?)/i;
const OUTLET_NAMES = ["Variety","The Hollywood Reporter","IndieWire","Deadline","Screen International","The Guardian","The New York Times","Los Angeles Times","CNA","Central News Agency","聯合新聞網","中央社","World of Reel","Toy-People"];
function decode(s) {
  return String(s || "").replace(/&nbsp;|&#160;/gi," ").replace(/&amp;/gi,"&").replace(/&quot;/gi,'"').replace(/&#39;|&apos;/gi,"'").replace(/&lt;/gi,"<").replace(/&gt;/gi,">").replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n))).replace(/&#x([\da-f]+);/gi,(_,n)=>String.fromCodePoint(parseInt(n,16)));
}
export function cleanContentText(html) {
  return decode(String(html || "").replace(/<!--[\s\S]*?-->/g," ").replace(/<(script|style|svg|noscript)[^>]*>[\s\S]*?<\/\1>/gi," ").replace(/<\/(?:p|div|li|h[1-6]|br|blockquote)>/gi,"\n").replace(/<[^>]+>/g," ")).replace(/[\t\r ]+/g," ").replace(/\n\s*/g,"\n").replace(/\n{2,}/g,"\n").trim();
}
export function normalizeContentUrl(raw, baseUrl = "") {
  try {
    const u = new URL(decode(raw), baseUrl || undefined);
    if (!/^https?:$/.test(u.protocol) || SOCIAL_HOST.test(u.hostname) || SHARE_PATH.test(u.pathname) || IMAGE_URL.test(u.pathname)) return "";
    u.hash = "";
    for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
    u.pathname = u.pathname.replace(/\/(?:amp|amp\/)$/i,"").replace(/\/+$/,"");
    u.hostname = u.hostname.toLowerCase().replace(/^www\./,"");
    u.protocol = "https:";
    u.searchParams.sort();
    return u.toString().replace(/\/$/,"");
  } catch { return ""; }
}
function meaningfulParagraphs(html) {
  const p = [...String(html || "").matchAll(/<(?:p|blockquote)\b[^>]*>([\s\S]*?)<\/(?:p|blockquote)>/gi)].map(m=>cleanContentText(m[1])).filter(x=>x.length>=35);
  if (p.length) return p;
  return cleanContentText(html).split(/\n+/).filter(x=>x.length>=35);
}
function quotedPassages(text) {
  const out = [];
  const re = /"([^"\n]{20,})"|“([^”\n]{20,})”|「([^」\n]{12,})」|『([^』\n]{12,})』|«([^»\n]{20,})»/g;
  for (const m of String(text || "").matchAll(re)) {
    const q = (m[1]||m[2]||m[3]||m[4]||m[5]||"").trim();
    const words = q.split(/\s+/).filter(Boolean).length;
    const cjk = (q.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu)||[]).length;
    if (words>=6 || cjk>=14) out.push(q.replace(/\s+/g," "));
  }
  return [...new Set(out)];
}
function citedOutlets(text) {
  const t = String(text || "");
  const found = [];
  for (const outlet of OUTLET_NAMES) {
    const escaped = outlet.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
    const re = new RegExp("(?:according to|told|in an? interview with|speaking to|via|reported by|as first reported by|in conversation with|cited by)\\s+(?:the )?"+escaped,"iu");
    if (re.test(t) || (/[中央社聯合新聞網]/u.test(outlet) && t.includes(outlet))) found.push(outlet);
  }
  return [...new Set(found)];
}
export function extractContentSignals(rawHtml, articleUrl = "", fallbackText = "", { leadLinksOnly = false } = {}) {
  const html = String(rawHtml || fallbackText || "");
  const leadParas = meaningfulParagraphs(html).slice(0,3);
  const leadText = leadParas.join("\n").slice(0,1200);
  const bodyText = cleanContentText(html).slice(0,4000);
  const leadHtml = [...html.matchAll(/<p\b[^>]*>[\s\S]*?<\/p>/gi)].slice(0,3).map(m=>m[0]).join(" ");
  const first = (leadLinksOnly ? (leadHtml || html) : html).slice(0,1200);
  const outboundUrls = [];
  for (const m of first.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>/gi)) {
    const url = normalizeContentUrl(m[1],articleUrl);
    if (!url) continue;
    const own = normalizeContentUrl(articleUrl);
    if (own && url===own) continue;
    if (!outboundUrls.includes(url)) outboundUrls.push(url);
  }
  const quotes = quotedPassages(leadText + "\n" + bodyText.slice(0,1200));
  // Keep citation clustering restricted to the lead. Scan body paragraphs
  // separately for commercial destinations, without retaining the article.
  const article = html.slice(0, 500000).match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1] || html.slice(0, 500000);
  const gambling = /casino|gambl|poker|betting|slots/i.test(article)
    && [...article.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].some(p =>
      [...p[1].matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["']/gi)].some(m => gamblingLink(m[1])));
  return { ...(gambling ? { gamblingLink: true } : {}), outboundUrls, leadText, bodyText, quotes, citedOutlets:citedOutlets(leadText), normalizedSlug: (()=>{try{return decode(new URL(articleUrl).pathname.split("/").filter(Boolean).join(" ")).replace(/[-_]+/g," ").toLowerCase()}catch{return ""}})() };
}
export function normalizeCanonicalUrl(url) { return normalizeContentUrl(url); }
