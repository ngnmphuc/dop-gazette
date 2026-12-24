// Hàm dùng chung cho script gom tin và script bản tin. Không cần thư viện ngoài.
import fs from "node:fs/promises";
import crypto from "node:crypto";

const SPECIAL = { "đ": "d", "Đ": "d", "ł": "l", "Ł": "l", "ø": "o", "Ø": "o", "æ": "ae", "Æ": "ae", "œ": "oe", "Œ": "oe", "ß": "ss", "ı": "i", "þ": "th", "ð": "d" };

/** Bỏ dấu Latin/Cyrillic, chữ thường; giữ nguyên khoảng trắng (dùng cho danh sách từ khoá). */
export function fold(s) {
  return String(s ?? "")
    .replace(/[đĐłŁøØæÆœŒßıþð]/g, (c) => SPECIAL[c])
    .normalize("NFD").replace(/[̀-ͯ]/g, "").normalize("NFC")
    .replace(/[’‘`´]/g, "'")
    .toLowerCase();
}

/** Chuẩn hoá để so khớp: bỏ dấu, chữ thường, gộp khoảng trắng. */
export function norm(s) {
  return fold(s).replace(/\s+/g, " ").trim();
}

export function slug(s) {
  return norm(s).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

export function hash(s, n = 12) {
  return crypto.createHash("sha1").update(String(s)).digest("hex").slice(0, n);
}

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", laquo: "«", raquo: "»", eacute: "é", egrave: "è", aacute: "á", agrave: "à", oacute: "ó", iacute: "í", uacute: "ú", ntilde: "ñ", ccedil: "ç", uuml: "ü", ouml: "ö", auml: "ä", copy: "©", reg: "®", trade: "™", middot: "·", bull: "•" };

export function decodeEntities(s) {
  return String(s ?? "").replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") {
      const cp = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 && cp < 0x110000 ? String.fromCodePoint(cp) : m;
    }
    const v = ENT[e.toLowerCase()];
    return v ?? m;
  });
}

function dropTags(s) {
  return s
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/(p|div|li|h\d)>/gi, " ")
    .replace(/<[^>]+>/g, " ");
}

/** Bỏ thẻ HTML, kể cả HTML bị mã hoá thành &lt;a&gt; (mô tả của Google News, nhiều RSS). */
export function stripHtml(s) {
  let t = dropTags(String(s ?? ""));
  for (let i = 0; i < 2 && /&(lt|gt|amp|quot|#\d+|#x[0-9a-f]+);/i.test(t); i++) t = dropTags(decodeEntities(t));
  return decodeEntities(t.replace(/<[^>]*$/, " ")).replace(/\s+/g, " ").trim();
}

export function clip(s, n) {
  s = String(s ?? "").trim();
  if (s.length <= n) return s;
  const cut = s.slice(0, n);
  const sp = cut.lastIndexOf(" ");
  return (sp > n * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,.;:–—-]+$/, "") + "…";
}

const TRACK = /^(utm_\w+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|ocid|cmpid|cmp|smid|smtyp|ref|ref_src|ref_url|src|source|igshid|si|feature|guccounter|guce_referrer\w*|_ga|_gl|at_\w+|itm_\w+|sr_share|share|taid|uo|ito|cvid|form|ei|ved|usg)$/i;

/** URL chuẩn để chống trùng: bỏ www, tham số theo dõi, dấu # và / cuối. */
export function canonUrl(u) {
  try {
    const url = new URL(u);
    if (!/^https?:$/.test(url.protocol)) return "";
    url.protocol = "https:";
    url.hash = "";
    let host = url.hostname.toLowerCase().replace(/^(www|m|amp|mobile)\./, "");
    if (host === "youtu.be") {
      const id = url.pathname.slice(1).split("/")[0];
      return id ? "https://youtube.com/watch?v=" + id : "";
    }
    if (host.endsWith("youtube.com")) {
      host = "youtube.com";
      const v = url.searchParams.get("v");
      if (v) return "https://youtube.com/watch?v=" + v;
      const sh = url.pathname.match(/^\/shorts\/([\w-]+)/);
      if (sh) return "https://youtube.com/watch?v=" + sh[1];
    }
    const keep = [];
    for (const [k, v] of url.searchParams) if (!TRACK.test(k) && !(k === "outputType" && v === "amp")) keep.push([k, v]);
    keep.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    let path = url.pathname.replace(/\/amp\/?$/i, "/").replace(/\/+$/, "");
    if (!path) path = "";
    const qs = keep.length ? "?" + keep.map(([k, v]) => encodeURIComponent(k) + "=" + encodeURIComponent(v)).join("&") : "";
    return "https://" + host + path + qs;
  } catch {
    return "";
  }
}

/** Link để hiển thị: giữ nguyên địa chỉ, chỉ bỏ tham số theo dõi và phần #. */
export function cleanUrl(u) {
  try {
    const url = new URL(u);
    url.hash = "";
    for (const k of [...url.searchParams.keys()]) if (TRACK.test(k)) url.searchParams.delete(k);
    return url.toString();
  } catch {
    return u;
  }
}

export function hostOf(u) {
  try {
    return new URL(u).hostname.toLowerCase().replace(/^(www|m|amp|mobile)\./, "");
  } catch {
    return "";
  }
}

/** Khoá tiêu đề để bắt bài trùng đăng lại ở nhiều nơi, kể cả tiêu đề ngắn nhưng có nội dung rõ (ví dụ tên khách mời). */
export function titleKey(t) {
  const k = norm(t).replace(/[^\p{L}\p{N} ]+/gu, " ").replace(/\s+/g, " ").trim();
  const words = k.split(" ").filter((w) => w.length >= 3);
  return k.length >= 16 && words.length >= 2 ? k.slice(0, 120) : "";
}

export async function readJSON(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, "utf8"));
  } catch {
    return fallback;
  }
}

/** Mảng JSON, mỗi bản ghi một dòng: đọc được, và git lưu thay đổi gọn. */
export function linesJSON(arr) {
  if (!arr.length) return "[\n]\n";
  return "[\n" + arr.map((x) => JSON.stringify(x)).join(",\n") + "\n]\n";
}

export async function writeLines(file, arr) {
  await fs.writeFile(file, linesJSON(arr));
}

export async function writePretty(file, obj) {
  await fs.writeFile(file, JSON.stringify(obj, null, 1) + "\n");
}

const VN_OFFSET = 7 * 3600 * 1000;
/** Ngày theo giờ Hà Nội (UTC+7, không đổi giờ mùa hè). */
export function vnDay(d) {
  const t = d instanceof Date ? d.getTime() : Date.parse(d);
  return new Date(t + VN_OFFSET).toISOString().slice(0, 10);
}
export function vnHour(d) {
  const t = d instanceof Date ? d.getTime() : Date.parse(d);
  return new Date(t + VN_OFFSET).getUTCHours();
}

// A date with no time zone ("2026-11-29 10:00", "Sat, 29 Nov 2026 10:00:00") is read as UTC, not as the time zone of
// the machine running the gatherer, so the same feed gives the same date everywhere.
export function withZone(s) {
  const v = String(s).trim();
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(v)) return v.replace(" ", "T") + "Z";
  if (/^(\w{3},?\s+)?\d{1,2}\s+\w{3,9}\s+\d{4}\s+\d{1,2}:\d{2}(:\d{2})?$/.test(v)) return v + " GMT";
  return v;
}
// Publication date written in an article's URL (/2026/11/29/…, /2026-11-29-…), for sources that give no date
export function urlDate(u) {
  const m = /\/((?:19|20)\d{2})[\/-](\d{1,2})[\/-](\d{1,2})(?=[\/-]|$)/.exec(String(u || ""));
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return isoOrNull(`${m[1]}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}T12:00:00Z`);
}

export function isoOrNull(s) {
  if (!s) return null;
  const t = Date.parse(withZone(s));
  if (!Number.isFinite(t)) return null;
  // Bỏ ngày vô lý (tương lai xa hoặc trước năm 1990).
  if (t > Date.now() + 2 * 86400000 || t < Date.UTC(1990, 0, 1)) return null;
  return new Date(t).toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Chạy các việc với số luồng giới hạn; lỗi của một việc không dừng việc khác. */
export async function pool(tasks, n) {
  const out = new Array(tasks.length);
  let i = 0;
  async function worker() {
    while (i < tasks.length) {
      const k = i++;
      try {
        out[k] = { ok: true, value: await tasks[k]() };
      } catch (e) {
        out[k] = { ok: false, error: e };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(n, tasks.length) }, worker));
  return out;
}

/** Lấy phần tử theo vòng: trả về các phần tử từ cursor, và cursor mới. */
export function rotate(arr, cursor, n) {
  if (!arr.length || n <= 0) return { pick: [], next: 0 };
  const c = ((cursor % arr.length) + arr.length) % arr.length;
  const pick = [];
  for (let k = 0; k < Math.min(n, arr.length); k++) pick.push(arr[(c + k) % arr.length]);
  return { pick, next: (c + pick.length) % arr.length };
}

/** The poster of a Wikipedia article (prop=pageimages, piprop=thumbnail|original). A resized picture may come from
 * another address than upload.wikimedia.org (24 Dec 2026: only the pictures small enough not to be resized passed, and
 * two films in five had no poster); then the original is used when it is a small non-free file, as film posters are. */
export function wikiPoster(page) {
  const host = /^https:\/\/upload\.wikimedia\.org\/wikipedia\//, t = String(page?.thumbnail?.source || ""), o = page?.original || {};
  if (host.test(t)) return t;
  const src = String(o.source || "");
  return host.test(src) && !/\/wikipedia\/commons\//.test(src) && (+o.width || 0) * (+o.height || 0) <= 1.5e6 && !/\.svg(?:$|\?)/i.test(src) ? src : "";
}
