// Pure Node.js media resolver for Videos & Podcasts (0 AI tokens, zero runtime dependencies):
// 1) Videos: extracts embeddable YouTube/Vimeo URLs from article HTML (<iframe>, og:video, twitter:player,
//    VideoObject JSON-LD). Articles with proprietary/blocked players are re-routed out of Videos to News/Interviews.
// 2) Podcasts: recovers missing direct .mp3/.m4a URLs via free iTunes Search API / show RSS feed.
//    Items with neither direct audioUrl nor YouTube ID are re-routed out of Podcasts (zero "Listen in the story").

import crypto from "node:crypto";
import { decodeEntities, norm } from "./util.mjs";

const YT_RE = /(?:youtube(?:-nocookie)?\.com\/(?:watch\?[^"'<\s]*v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/i;
const VIMEO_RE = /(?:player\.vimeo\.com\/video\/|vimeo\.com\/(?:channels\/[\w-]+\/|groups\/[^/]+\/videos\/|ondemand\/[^/]+\/)?)(\d{6,12})(?:\/([0-9a-f]{6,16}))?/i;
const AUDIO_EXT_RE = /\.(?:mp3|m4a|aac|ogg|opus|wav)(?:\?|#|$)/i;

export function extractYouTubeId(url) {
  const m = YT_RE.exec(String(url || ""));
  return m ? m[1] : "";
}

export function extractVimeoId(url) {
  const m = VIMEO_RE.exec(String(url || ""));
  if (!m) return null;
  return { id: m[1], h: m[2] || "" };
}

export function canonicalVideoUrl(ytId, vm) {
  if (ytId) return `https://www.youtube.com/watch?v=${ytId}`;
  if (vm && vm.id) return `https://vimeo.com/${vm.id}${vm.h ? "/" + vm.h : ""}`;
  return "";
}

function classifyEmbedUrl(raw) {
  const u = decodeEntities(String(raw || "").trim());
  if (!u) return null;
  const ytId = extractYouTubeId(u);
  if (ytId) return { embeddable: true, provider: "youtube", ytId, vmId: "", vidUrl: canonicalVideoUrl(ytId, null) };
  const vm = extractVimeoId(u);
  if (vm) return { embeddable: true, provider: "vimeo", ytId: "", vmId: vm.id, vidUrl: canonicalVideoUrl("", vm) };
  return null;
}

/**
 * Extract an embeddable YouTube or Vimeo URL from raw article HTML (0 AI tokens).
 * Checks: <iframe> src/data-src, og:video / og:video:url / og:video:secure_url, twitter:player, and VideoObject JSON-LD.
 */
export function extractEmbedFromHtml(html) {
  const s = String(html || "");
  if (!s) return { embeddable: false, provider: "", ytId: "", vmId: "", vidUrl: "" };

  // 1. <iframe> tags (src, data-src, data-lazy-src)
  for (const m of s.matchAll(/<iframe\b[^>]*>/gi)) {
    const tag = m[0];
    for (const am of tag.matchAll(/\b(?:src|data-src|data-lazy-src)\s*=\s*["']([^"']+)["']/gi)) {
      const hit = classifyEmbedUrl(am[1]);
      if (hit) return hit;
    }
  }

  // 2. Meta tags: og:video, og:video:url, og:video:secure_url, twitter:player
  for (const m of s.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    if (!/\b(?:property|name)\s*=\s*["'](?:og:video(?::(?:secure_url|url))?|twitter:player)["']/i.test(tag)) continue;
    const cm = /\bcontent\s*=\s*["']([^"']+)["']/i.exec(tag);
    if (!cm) continue;
    const hit = classifyEmbedUrl(cm[1]);
    if (hit) return hit;
  }

  // 3. JSON-LD VideoObject (embedUrl / contentUrl)
  for (const m of s.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const parsed = JSON.parse(m[1].trim());
      const queue = Array.isArray(parsed) ? [...parsed] : [parsed];
      while (queue.length) {
        const node = queue.shift();
        if (!node || typeof node !== "object") continue;
        if (Array.isArray(node["@graph"])) queue.push(...node["@graph"]);
        const types = Array.isArray(node["@type"]) ? node["@type"] : [node["@type"]];
        const isVideo = types.some((t) => /VideoObject/i.test(String(t || "")));
        if (isVideo) {
          for (const candidate of [node.embedUrl, node.contentUrl, node.url]) {
            const hit = classifyEmbedUrl(candidate);
            if (hit) return hit;
          }
        }
        if (node.video && typeof node.video === "object") queue.push(node.video);
      }
    } catch { /* malformed JSON-LD ignored */ }
  }

  return { embeddable: false, provider: "", ytId: "", vmId: "", vidUrl: "" };
}

/** Resolve a video item to a directly embeddable YouTube/Vimeo URL or mark it for re-routing to News/Interviews */
export async function resolveVideoEmbed(item, { fetchImpl = fetch, timeoutMs = 10000 } = {}) {
  const existing = classifyEmbedUrl(item?.vidUrl || item?.u || "");
  if (existing) {
    return { ...existing, srcArticle: item?.srcArticle || (item?.vidUrl && item.vidUrl !== item.u ? item.u : "") };
  }
  const url = String(item?.u || "").trim();
  if (!/^https?:\/\//i.test(url) || typeof fetchImpl !== "function") {
    return { embeddable: false, reroute: true, provider: "", ytId: "", vmId: "", vidUrl: "" };
  }
  const ac = typeof AbortController === "function" ? new AbortController() : null;
  const timer = ac ? setTimeout(() => ac.abort(), timeoutMs) : null;
  try {
    const res = await fetchImpl(url, {
      redirect: "follow",
      headers: { "user-agent": "Mozilla/5.0 (compatible; DoPGazette/1.0)", accept: "text/html,*/*;q=0.5" },
      ...(ac ? { signal: ac.signal } : {}),
    });
    if (!res || !res.ok) return { embeddable: false, reroute: true, provider: "", ytId: "", vmId: "", vidUrl: "" };
    const html = await res.text();
    const hit = extractEmbedFromHtml(html);
    if (hit.embeddable) return { ...hit, srcArticle: url };
    return { embeddable: false, reroute: true, provider: "", ytId: "", vmId: "", vidUrl: "" };
  } catch {
    return { embeddable: false, reroute: true, provider: "", ytId: "", vmId: "", vidUrl: "" };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function titleOverlap(a, b) {
  const wa = new Set(norm(a).split(" ").filter((w) => w.length >= 3));
  const wb = new Set(norm(b).split(" ").filter((w) => w.length >= 3));
  if (!wa.size || !wb.size) return 0;
  let shared = 0;
  for (const w of wa) if (wb.has(w)) shared++;
  return shared / Math.min(wa.size, wb.size);
}

/**
 * Recover a direct podcast audio URL (.mp3/.m4a) via iTunes Search API + show RSS fallback.
 * Returns { playable, mode: "audio" | "youtube" | "", au, ytId, reroute }.
 */
export async function recoverPodcastAudio(item, { fetchImpl = fetch, timeoutMs = 10000 } = {}) {
  const existingAu = String(item?.au || "").trim();
  if (/^https?:\/\//i.test(existingAu)) {
    return { playable: true, mode: "audio", au: existingAu.replace(/^http:/i, "https:"), ytId: "", reroute: false };
  }
  const ytId = extractYouTubeId(item?.vidUrl || item?.u || "");
  if (ytId) {
    return { playable: true, mode: "youtube", au: "", ytId, reroute: false };
  }
  if (typeof fetchImpl !== "function") {
    return { playable: false, mode: "", au: "", ytId: "", reroute: true };
  }

  const title = String(item?.t || "").trim();
  const show = String(item?.s || "").trim();
  if (!title) return { playable: false, mode: "", au: "", ytId: "", reroute: true };

  const query = [show, title].filter(Boolean).join(" ").slice(0, 140);
  const searchUrl = `https://itunes.apple.com/search?media=podcast&entity=podcastEpisode&limit=6&term=${encodeURIComponent(query)}`;

  const ac = typeof AbortController === "function" ? new AbortController() : null;
  const timer = ac ? setTimeout(() => ac.abort(), timeoutMs) : null;
  try {
    const res = await fetchImpl(searchUrl, {
      headers: { accept: "application/json", "user-agent": "Mozilla/5.0 (compatible; DoPGazette/1.0)" },
      ...(ac ? { signal: ac.signal } : {}),
    });
    if (res && res.ok) {
      const data = await res.json();
      const results = Array.isArray(data?.results) ? data.results : [];
      for (const r of results) {
        const score = titleOverlap(title, r?.trackName || "");
        if (score < 0.6) continue;
        const epUrl = String(r?.episodeUrl || "").trim();
        if (/^https?:\/\//i.test(epUrl) && (AUDIO_EXT_RE.test(epUrl) || /audio/i.test(String(r?.episodeContentType || "")))) {
          return { playable: true, mode: "audio", au: epUrl.replace(/^http:/i, "https:"), ytId: "", reroute: false };
        }
        // Fallback: inspect show's feedUrl RSS for matching <enclosure>
        const feedUrl = String(r?.feedUrl || "").trim();
        if (/^https?:\/\//i.test(feedUrl)) {
          const fr = await fetchImpl(feedUrl, { headers: { "user-agent": "Mozilla/5.0 (compatible; DoPGazette/1.0)" }, ...(ac ? { signal: ac.signal } : {}) }).catch(() => null);
          if (fr && fr.ok) {
            const xml = await fr.text();
            for (const bm of xml.matchAll(/<item[\s>][\s\S]*?<\/item>/gi)) {
              const block = bm[0];
              const tm = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(block);
              const enc = /<enclosure\b[^>]*\burl\s*=\s*["']([^"']+)["']/i.exec(block);
              if (!tm || !enc) continue;
              const epTitle = decodeEntities(tm[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1"));
              if (titleOverlap(title, epTitle) >= 0.6 && /^https?:\/\//i.test(enc[1])) {
                return { playable: true, mode: "audio", au: decodeEntities(enc[1]).replace(/^http:/i, "https:"), ytId: "", reroute: false };
              }
            }
          }
        }
      }
    }
  } catch { /* fall through to reroute */ }
  finally {
    if (timer) clearTimeout(timer);
  }
  return { playable: false, mode: "", au: "", ytId: "", reroute: true };
}

export function canonicalVideoKey(url) {
  const ytId = extractYouTubeId(url);
  if (ytId) return `yt:${ytId}`;
  const vm = extractVimeoId(url);
  if (vm && vm.id) return `vm:${vm.id}`;
  return "";
}

const ARTICLE_VIDEO_HINT_RE = /\b(watch|video|behind the scenes|bts|featurette|breakdown|masterclass|q&a|clip|shot on|how .{3,40} was (?:shot|filmed|lit)|cinematography breakdown)\b/i;

export function mirroredVideoId(vKey, articleId = "") {
  return "f" + crypto.createHash("sha1").update(`video:${vKey}:${articleId}`).digest("hex").slice(0, 10);
}

/**
 * Deterministic (0 Gemini calls) sync: scan non-video articles across Home / News / Film Press
 * for valid YouTube or Vimeo videos (inline fields, embeds, or HTML), and mirror unique videos
 * into the Videos feed with strict canonical videoId deduplication and article backlink.
 */
export async function syncArticleVideos(items, { fetchImpl = null, maxArticleVideoFetches = 8 } = {}) {
  const list = Array.isArray(items) ? items : [];
  const seenVideoKeys = new Set();
  const seenIds = new Set();

  for (const x of list) {
    if (!x || x._drop) continue;
    if (x.id) seenIds.add(x.id);
    if (x.m === "v" || x.k === "Video") {
      const vk = canonicalVideoKey(x.vidUrl || x.u);
      if (vk) seenVideoKeys.add(vk);
    }
  }

  const mirrored = [];
  let fetches = 0;

  for (const x of list) {
    if (!x || x._drop) continue;
    if (x.m === "v" || x.m === "a" || x.k === "Podcast" || x.fromArticle) continue;
    if (x.ai && x.ai.k === "reject") continue;

    // 1. Check inline fields (vidUrl, url, excerpt, raw html) — 0 network calls
    let hit = classifyEmbedUrl(x.vidUrl)
      || classifyEmbedUrl(x.u)
      || (x.html ? extractEmbedFromHtml(x.html) : null)
      || (x.x ? classifyEmbedUrl(x.x) : null);
    if (hit && !hit.embeddable) hit = null;

    // 2. Bounded HTML embed scan for articles whose title/excerpt hints at an embedded video
    if (!hit && typeof fetchImpl === "function" && fetches < maxArticleVideoFetches && /^https?:\/\//i.test(String(x.u || ""))) {
      const textHint = `${x.t || ""} ${x.te || ""} ${x.x || ""}`;
      if (ARTICLE_VIDEO_HINT_RE.test(textHint)) {
        fetches++;
        const r = await resolveVideoEmbed(x, { fetchImpl });
        if (r && r.embeddable && r.vidUrl) hit = r;
      }
    }

    if (!hit || !hit.vidUrl) continue;
    const vKey = canonicalVideoKey(hit.vidUrl);
    if (!vKey || seenVideoKeys.has(vKey)) continue;
    seenVideoKeys.add(vKey);

    const vidId = mirroredVideoId(vKey, x.id || "");
    if (seenIds.has(vidId)) continue;
    seenIds.add(vidId);

    const thumb = (x.i && /^https?:\/\//i.test(x.i))
      ? x.i
      : (hit.ytId ? `https://i.ytimg.com/vi/${hit.ytId}/hqdefault.jpg` : "");

    const mirroredItem = {
      id: vidId,
      t: x.t || "",
      ...(x.te ? { te: x.te } : {}),
      u: hit.vidUrl,
      vidUrl: hit.vidUrl,
      articleUrl: x.u || "",
      srcArticle: x.u || "",
      fromArticle: true,
      s: x.s || "",
      d: x.d || "",
      p: x.p || x.at || "",
      at: x.at || x.p || "",
      k: "Video",
      m: "v",
      v: hit.provider === "youtube" ? "yt" : "vm",
      l: x.l || "en",
      ...(thumb ? { i: thumb } : {}),
      ...(Array.isArray(x.n) && x.n.length ? { n: x.n.slice() } : {}),
      ...(Array.isArray(x.tg) && x.tg.length ? { tg: x.tg.slice() } : {}),
      ...(Array.isArray(x.rt) && x.rt.length ? { rt: x.rt.slice() } : {}),
      ...(x.sc != null ? { sc: x.sc } : {}),
    };
    mirrored.push(mirroredItem);
  }

  for (const m of mirrored) list.push(m);
  return { articleVideosMirrored: mirrored.length, mirrored };
}

/**
 * Post-process newly gathered media items (Videos & Podcasts) with bounded fetches:
 * - Video items without direct YT/Vimeo URL get HTML embed extraction; unembeddable ones re-route to m="t".
 * - Podcast items without direct audioUrl or YT ID get iTunes/RSS MP3 recovery; unplayable ones re-route to m="t".
 * - Articles containing valid YouTube/Vimeo embeds/links are deterministically mirrored into the Videos tab.
 */
export async function resolveGatheredMedia(items, { fetchImpl = fetch, maxVideoFetches = 12, maxPodLookups = 10, maxArticleVideoFetches = 8 } = {}) {
  let vidResolved = 0, vidRerouted = 0, podRecovered = 0, podRerouted = 0;
  let vidFetches = 0, podLookups = 0;

  for (const x of Array.isArray(items) ? items : []) {
    if (!x || x._drop) continue;

    // 1. Videos tab items
    if (x.m === "v") {
      if (classifyEmbedUrl(x.vidUrl || x.u)) continue;
      if (vidFetches >= maxVideoFetches) {
        x.m = "t";
        vidRerouted++;
        continue;
      }
      vidFetches++;
      const r = await resolveVideoEmbed(x, { fetchImpl });
      if (r.embeddable && r.vidUrl) {
        x.vidUrl = r.vidUrl;
        if (r.srcArticle && r.srcArticle !== r.vidUrl) x.srcArticle = r.srcArticle;
        if (r.provider === "youtube") x.v = "yt";
        vidResolved++;
      } else {
        x.m = "t";
        vidRerouted++;
      }
      continue;
    }

    // 2. Podcasts tab items
    if (x.m === "a" || x.k === "Podcast") {
      if (/^https?:\/\//i.test(String(x.au || "")) || extractYouTubeId(x.vidUrl || x.u)) continue;
      if (podLookups >= maxPodLookups) {
        x.m = "t";
        if (x.k === "Podcast") x.k = "Interviews";
        podRerouted++;
        continue;
      }
      podLookups++;
      const r = await recoverPodcastAudio(x, { fetchImpl });
      if (r.playable && r.au) {
        x.au = r.au;
        x.m = "a";
        podRecovered++;
      } else if (r.playable && r.ytId) {
        x.vidUrl = canonicalVideoUrl(r.ytId, null);
        podRecovered++;
      } else {
        x.m = "t";
        if (x.k === "Podcast") x.k = "Interviews";
        podRerouted++;
      }
    }
  }

  // 3. Mirror articles containing valid YouTube/Vimeo videos into Videos (strictly deduplicated by canonical videoId)
  const syncRes = await syncArticleVideos(items, { fetchImpl, maxArticleVideoFetches });

  return { vidResolved, vidRerouted, podRecovered, podRerouted, articleVideosMirrored: syncRes.articleVideosMirrored };
}
