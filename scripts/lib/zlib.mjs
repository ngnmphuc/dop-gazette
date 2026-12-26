// Z-Library availability verifier & search URL builder for Books (#books).
// Mechanism mirrors Torrent:
//   1. Search by Title + Author
//   2. Fallback to ISBN when Title + Author returns no match and the book has an ISBN
// Zero external dependencies; uses standard fetchText callback so tests can mock it offline.

export const ZLIB_ORIGIN = "https://z-lib.id";

const BLOCK_RE = /checking your browser|just a moment|cf-browser-verification|attention required! \| cloudflare|enable javascript and cookies/i;

function fold(s) {
  return String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’]s\b/g, "s")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function titleWords(s) {
  const clean = fold(String(s || "").replace(/\b(\d+(st|nd|rd|th)|first|second|third|fourth|fifth|sixth|seventh|revised|expanded|updated|anniversary)\s+edition\b/gi, ""));
  const stop = new Set(["the", "a", "an", "of", "and", "in", "on", "to", "for", "with", "by", "at", "from"]);
  const all = clean.split(/\s+/).filter(Boolean);
  const sig = all.filter((w) => w.length >= 2 && !stop.has(w));
  return sig.length ? sig : all;
}

function authorSurname(author) {
  if (!author) return "";
  const cleaned = String(author)
    .replace(/\b(ASC|BSC|BSC\.|SOC|AIC|AFC|BVK|CSC|ACS|NZCS|SASC|IMAGO|CBE|OBE|MBE|Jr\.?|Sr\.?|Ph\.?D\.?)\b/gi, "")
    .replace(/[.,]+$/g, "")
    .trim();
  if (!cleaned) return "";
  if (cleaned.includes(",")) return fold(cleaned.split(",")[0]);
  const parts = fold(cleaned).split(/\s+/).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : "";
}

function cleanIsbn(x) {
  return String(x || "").replace(/[^0-9Xx]/g, "").toUpperCase();
}

function bookIsbns(book) {
  const out = [];
  for (const x of [book && book.isbn13, ...((book && book.isbns) || [])]) {
    const c = cleanIsbn(x);
    if (c.length === 10 || c.length === 13) {
      if (!out.includes(c)) out.push(c);
    }
  }
  return out;
}

export function zlibSearchUrl(book, mode = "title", origin = ZLIB_ORIGIN) {
  if (!book) return "";
  if (mode === "isbn") {
    const isbns = bookIsbns(book);
    if (!isbns.length) return "";
    return `${origin}/s?q=${encodeURIComponent(isbns[0])}`;
  }
  const author = (book.authors || [])[0] || "";
  const q = [book.title || "", author].filter(Boolean).join(" ").trim();
  if (!q) return "";
  return `${origin}/s?q=${encodeURIComponent(q)}`;
}

function stripTags(html) {
  return String(html || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(parseInt(d, 10)))
    .replace(/\s+/g, " ")
    .trim();
}

export function parseZlibHtml(html, book, origin = ZLIB_ORIGIN) {
  if (!html || typeof html !== "string" || !book || !book.title) return { ok: false };
  const isbns = bookIsbns(book);
  const wantNorm = fold(book.title);
  const wantWords = titleWords(book.title);
  const wantSurnames = (book.authors || []).map(authorSurname).filter((s) => s.length >= 2);

  // Split by result item containers used by z-lib.id SSR HTML
  const chunks = html.split(/class="[^"]*resItemBoxBooks[^"]*"/i).slice(1);
  for (const rawChunk of chunks) {
    const chunk = rawChunk.slice(0, 4500);
    const linkM = /<h3[^>]*itemprop="name"[^>]*>[\s\S]*?<a[^>]+href="(\/book\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(chunk)
      || /<a[^>]+href="(\/book\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(chunk);
    if (!linkM) continue;
    const href = linkM[1];
    const cardTitle = stripTags(linkM[2]);
    const cardTitleNorm = fold(cardTitle);
    if (!cardTitleNorm) continue;

    // 1. Direct ISBN match in data-isbn or card body
    if (isbns.length) {
      const isbnAttr = (/data-isbn="([^"]*)"/i.exec(chunk) || [])[1] || "";
      const cardDigits = cleanIsbn(isbnAttr) + " " + cleanIsbn(stripTags(chunk));
      if (isbns.some((code) => cardDigits.includes(code))) {
        return { ok: true, url: origin + href };
      }
    }

    // 2. Title + Author match
    const exactOrPrefix = cardTitleNorm === wantNorm
      || cardTitleNorm.startsWith(wantNorm + " ")
      || wantNorm.startsWith(cardTitleNorm + " ");
    const cardWords = new Set(titleWords(cardTitle));
    const hits = wantWords.filter((w) => cardWords.has(w)).length;
    const ratio = wantWords.length ? hits / wantWords.length : 0;
    const titleOk = exactOrPrefix || (wantWords.length >= 2 && ratio >= 0.75);
    if (!titleOk) continue;

    if (wantSurnames.length) {
      const authBlock = (/<div[^>]*class="[^"]*authors[^"]*"[^>]*>([\s\S]*?)<\/div>/i.exec(chunk) || [])[1] || chunk;
      const authNorm = fold(stripTags(authBlock));
      const authorOk = wantSurnames.some((s) => authNorm.includes(s));
      if (!authorOk) {
        // Allow very distinctive 4+ word exact title match only if card has no author text
        if (!(wantWords.length >= 4 && hits === wantWords.length && !/class="[^"]*authors/i.test(chunk))) continue;
      }
    }

    return { ok: true, url: origin + href };
  }
  return { ok: false };
}

export async function verifyBookZlib(book, fetchText, opts = {}) {
  const origin = opts.origin || ZLIB_ORIGIN;
  const publicOrigin = opts.publicOrigin || ZLIB_ORIGIN;
  const nowIso = opts.nowIso || new Date().toISOString();
  const state = opts.state || { fails: 0, tripped: false };
  const gapMs = opts.gapMs || 0;
  const sleep = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

  if (state.tripped) return book && book.zlib ? book.zlib : null;

  async function tryMode(mode) {
    const url = zlibSearchUrl(book, mode, origin);
    if (!url) return { ok: false, skipped: true };
    const html = await fetchText(url);
    if (!html || BLOCK_RE.test(html)) {
      const err = new Error("Z-Library blocked or challenge page");
      err.blocked = true;
      throw err;
    }
    state.fails = 0;
    return parseZlibHtml(html, book, publicOrigin);
  }

  try {
    // 1. Primary: Title + Author
    const r1 = await tryMode("title");
    if (r1.ok) {
      return { ok: true, by: "title_author", url: r1.url, checkedAt: nowIso };
    }
    // 2. Fallback: ISBN (only if book has ISBN and Title+Author returned no match)
    if (bookIsbns(book).length) {
      await sleep(gapMs);
      const r2 = await tryMode("isbn");
      if (r2.ok) {
        return { ok: true, by: "isbn", url: r2.url, checkedAt: nowIso };
      }
    }
    return { ok: false, checkedAt: nowIso };
  } catch {
    state.fails = (state.fails || 0) + 1;
    if (state.fails >= 3) state.tripped = true;
    // Preserve previous verified result on transient error
    return book && book.zlib ? book.zlib : null;
  }
}
