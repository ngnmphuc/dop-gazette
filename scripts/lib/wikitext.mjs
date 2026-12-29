// Đọc wikitext của Wikipedia: làm sạch chữ, bảng (wikitable), danh sách giải thưởng, infobox phim.
import { decodeEntities } from "./util.mjs";

/** Cắt chuỗi theo dấu phân cách, bỏ qua phần nằm trong [[ ]] và {{ }}. */
export function splitTop(s, sep) {
  const out = [];
  let depthL = 0, depthT = 0, cur = "";
  for (let i = 0; i < s.length; i++) {
    const two = s.slice(i, i + 2);
    if (two === "[[") { depthL++; cur += two; i++; continue; }
    if (two === "]]" && depthL) { depthL--; cur += two; i++; continue; }
    if (two === "{{") { depthT++; cur += two; i++; continue; }
    if (two === "}}" && depthT) { depthT--; cur += two; i++; continue; }
    if (!depthL && !depthT && s.startsWith(sep, i)) { out.push(cur); cur = ""; i += sep.length - 1; continue; }
    cur += s[i];
  }
  out.push(cur);
  return out;
}

/** Vị trí ký tự c đầu tiên nằm ngoài [[ ]] và {{ }} (-1 nếu không có). */
export function indexTop(s, c, from = 0) {
  let depthL = 0, depthT = 0;
  for (let i = from; i < s.length; i++) {
    const two = s.slice(i, i + 2);
    if (two === "[[") { depthL++; i++; continue; }
    if (two === "]]" && depthL) { depthL--; i++; continue; }
    if (two === "{{") { depthT++; i++; continue; }
    if (two === "}}" && depthT) { depthT--; i++; continue; }
    if (!depthL && !depthT && s[i] === c) return i;
  }
  return -1;
}

function stripRefs(s) {
  return s
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<ref\b[^>]*\/>/gi, "")
    .replace(/<ref\b[^>]*>[\s\S]*?<\/ref>/gi, "")
    .replace(/<ref\b[^>]*>[\s\S]*$/gi, "");
}

/** Bỏ [[File:…]] / [[Image:…]] kể cả khi chú thích có link lồng nhau. */
function stripFiles(s) {
  let out = "", i = 0;
  while (i < s.length) {
    const m = s.slice(i).match(/^\[\[(File|Image|Tập tin):/i);
    if (m) {
      let depth = 0, j = i;
      for (; j < s.length; j++) {
        if (s.startsWith("[[", j)) { depth++; j++; }
        else if (s.startsWith("]]", j)) { depth--; j++; if (!depth) break; }
      }
      i = j + 1;
      continue;
    }
    out += s[i++];
  }
  return out;
}

const LIST_TPL = /^(hlist|flatlist|plainlist|plain list|ubl|unbulleted list|bulleted list|ublist|collapsible list|nowrap list)$/i;
const KEEP_FIRST = /^(nowrap|small|big|nobold|noitalic|lang-?[a-z-]*|transliteration|abbr|sic|title case|longitem|center|centre|resize|em|strong|var|font)$/i;

/** Thay template trong cùng (không lồng) bằng chữ thường. */
function expandTemplate(body) {
  const parts = splitTop(body, "|").map((p) => p.trim());
  const name = (parts[0] || "").trim();
  const args = parts.slice(1).filter((a) => !/^[a-z_ ]+\s*=/i.test(a));
  const named = Object.fromEntries(parts.slice(1).filter((a) => /^[a-z_ ]+\s*=/i.test(a)).map((a) => [a.slice(0, a.indexOf("=")).trim().toLowerCase(), a.slice(a.indexOf("=") + 1).trim()]));
  if (LIST_TPL.test(name)) {
    const items = args.length === 1 && /(^|\n)\s*\*/.test(args[0]) ? args[0].split(/(?:^|\n)\s*\*+/).map((x) => x.trim()).filter(Boolean) : args;
    return items.join(", ");
  }
  if (/^(ill|interlanguage link|illm|ill2)$/i.test(name)) return named.lt || args[0] || "";
  if (/^sort$/i.test(name)) return args[1] || args[0] || "";
  if (/^(sortname)$/i.test(name)) return [args[0], args[1]].filter(Boolean).join(" ");
  if (/^(lang|lang-x)$/i.test(name)) return args[1] || "";
  if (KEEP_FIRST.test(name)) return args[0] || "";
  if (/^nihongo/i.test(name)) return args[0] || args[1] || "";
  if (/^(flag|flagcountry|flagu|flag country)$/i.test(name)) return args[0] || "";
  if (/^(film date|start date|end date|dts)$/i.test(name)) return args.join("-");
  if (/^award category$/i.test(name)) return args[1] || "";
  if (/^(efn|refn|ref|r|rp|cite|citation|sfn|dagger|double dagger|\*|flagicon|nbsp|ndash|mdash)/i.test(name)) return name === "ndash" ? "–" : name === "mdash" ? "—" : name === "nbsp" ? " " : "";
  return "";
}

export function expandTemplates(s) {
  let prev;
  let guard = 0;
  do {
    prev = s;
    s = s.replace(/\{\{([^{}]*)\}\}/g, (m, body) => expandTemplate(body));
  } while (s !== prev && guard++ < 20);
  return s;
}

/** [[A|B]] → B, [[A]] → A. */
export function unlink(s) {
  return s.replace(/\[\[([^\[\]|]*)\|([^\[\]]*)\]\]/g, "$2").replace(/\[\[:?([^\[\]|]*)\]\]/g, (m, a) => a.replace(/^[a-z]{2,3}:/, ""));
}

/** Wikitext → chữ thường, gọn. */
export function clean(s) {
  let t = String(s ?? "");
  t = stripRefs(t);
  t = stripFiles(t);
  t = t.replace(/<br\s*\/?>/gi, ", ");
  t = expandTemplates(t);
  t = unlink(t);
  t = t.replace(/'''''|'''|''/g, "");
  t = t.replace(/<[^>]+>/g, "");
  t = decodeEntities(t);
  t = t.replace(/\[https?:\/\/\S+\s([^\]]+)\]/g, "$1").replace(/\[https?:\/\/[^\]]+\]/g, "");
  return t.replace(/\s+/g, " ").replace(/\s+,/g, ",").replace(/^[\s,;:–—-]+|[\s,;:–—-]+$/g, "").trim();
}

/** Đích của link đầu tiên (không tính File:). */
export function firstLink(s) {
  const t = stripFiles(stripRefs(String(s ?? "")));
  const m = t.match(/\[\[([^\[\]|#]+)(?:#[^\[\]|]*)?(?:\|[^\[\]]*)?\]\]/);
  return m && !/^[a-z]{2,3}:/i.test(m[1]) ? m[1].trim() : "";
}

/** Danh sách tên: "A, B and C" → [A, B, C]. */
export function splitNames(s) {
  return clean(String(s ?? "").replace(/\n\s*[*#]*\s*/g, ", "))
    .split(/\s*(?:,|;|\/|\band\b|&|\n)\s*/)
    .map((x) => x.replace(/\(.*?\)/g, "").trim())
    .filter((x) => x && x.length > 1 && x.length < 60 && !/^(with|et al\.?|etc\.?)$/i.test(x));
}

/** Đọc bảng wikitable đầu tiên trong đoạn wikitext. Trả về { headers, rows: [{cells:[raw…], attrs}] } */
export function parseTable(wt) {
  const start = wt.search(/^[ \t]*\{\|/m); // not \s*: that would start on the blank line before the table
  if (start < 0) return null;
  const lines = wt.slice(start).split("\n");
  const rows = [];
  let cur = null, curAttrs = "", depth = 0;
  for (let k = 1; k < lines.length; k++) {
    const raw = lines[k];
    const l = raw.trim();
    if (/^\{\|/.test(l)) { depth++; if (cur && cur.length) cur[cur.length - 1].text += "\n" + raw; continue; }
    if (/^\|\}/.test(l)) { if (depth) { depth--; if (cur && cur.length) cur[cur.length - 1].text += "\n" + raw; continue; } break; }
    if (depth) { if (cur && cur.length) cur[cur.length - 1].text += "\n" + raw; continue; }
    if (/^\|\+/.test(l)) continue;
    if (/^\|-/.test(l)) {
      if (cur && cur.length) rows.push({ cells: cur, attrs: curAttrs });
      cur = [];
      curAttrs = l.slice(2);
      continue;
    }
    if (!cur) cur = [];
    if (l.startsWith("!") || l.startsWith("|")) {
      const head = l.startsWith("!");
      const parts = splitTop(l.slice(1), head ? "!!" : "||");
      if (head && parts.length === 1) parts.splice(0, 1, ...splitTop(l.slice(1), "||"));
      for (const p of parts) cur.push(cell(p, head));
      continue;
    }
    if (cur.length) cur[cur.length - 1].text += "\n" + raw;
  }
  if (cur && cur.length) rows.push({ cells: cur, attrs: curAttrs });
  return rows;
}

function cell(p, head) {
  const i = indexTop(p, "|");
  let attrs = "", text = p;
  if (i > -1 && p[i + 1] !== "|") {
    const before = p.slice(0, i);
    if (/=/.test(before) && !/\[\[|\{\{|''/.test(before)) {
      attrs = before;
      text = p.slice(i + 1);
    }
  }
  const span = (name) => {
    const m = attrs.match(new RegExp(name + '\\s*=\\s*"?(\\d+)', "i"));
    return m ? Math.max(1, Math.min(20, parseInt(m[1], 10))) : 1;
  };
  return { head, text: text.trim(), attrs, colspan: span("colspan"), rowspan: span("rowspan") };
}

/** Bảng → lưới cột (xử lý colspan/rowspan). Trả về { header: [tên cột], grid: [[{text, attrs}]], rowAttrs } */
export function tableGrid(rows) {
  if (!rows || !rows.length) return null;
  let hi = rows.findIndex((r) => r.cells.length && r.cells.every((c) => c.head));
  if (hi < 0) hi = 0;
  const header = [];
  for (const c of rows[hi].cells) for (let k = 0; k < c.colspan; k++) header.push(clean(c.text).toLowerCase());
  const grid = [], rowAttrs = [];
  const carry = [];
  for (const r of rows.slice(hi + 1)) {
    const out = [];
    let col = 0;
    const cells = r.cells.slice();
    while (cells.length || (carry[col] && carry[col].left > 0)) {
      if (carry[col] && carry[col].left > 0) {
        out[col] = carry[col].cell;
        carry[col].left--;
        col++;
        continue;
      }
      if (!cells.length) break;
      const c = cells.shift();
      for (let k = 0; k < c.colspan; k++) {
        out[col + k] = c;
        if (c.rowspan > 1) carry[col + k] = { cell: c, left: c.rowspan - 1 };
      }
      col += c.colspan;
    }
    while (carry[col] && carry[col].left > 0) { out[col] = carry[col].cell; carry[col].left--; col++; }
    grid.push(out);
    rowAttrs.push(r.attrs || "");
  }
  return { header, grid, rowAttrs };
}

/** Lấy danh sách phim từ bảng tranh giải. */
export function filmsFromTable(wt) {
  const g = tableGrid(parseTable(wt));
  if (!g) return [];
  const find = (re) => g.header.findIndex((h) => re.test(h));
  let ti = find(/english title/);
  if (ti < 0) ti = find(/^(title|film|films|english-language title)/);
  if (ti < 0) ti = 0;
  const oi = find(/original title/);
  const di = find(/^(?:film )?director(?!.*photograph)|directed by/);
  const pi = find(/cinematograph|director of photography|^dop$|^dp$/);
  const ci = find(/countr/);
  const films = [];
  g.grid.forEach((row, k) => {
    const tc = row[ti];
    if (!tc) return;
    // A cell spanning the whole row is a sub-heading or a note, not a film
    if (tc.colspan >= Math.max(2, g.header.length - 1)) return;
    let t = clean(tc.text);
    let note = "";
    const nm = t.match(/\s*\((opening|closing) film\)\s*$/i);
    if (nm) { note = nm[1].toLowerCase() + " film"; t = t.slice(0, nm.index); }
    t = t.replace(/\s*\((?:QP|[A-Z]{1,3})\)\s*$/, "").replace(/[\s*†‡§¤#]+$/, "").trim();
    if (!t || t.length > 160 || /\[\[|\]\]|\{\{|^colspan|^rowspan|^style\s*=/i.test(t)) return;
    const o = oi > -1 && row[oi] && row[oi] !== tc ? clean(row[oi].text).replace(/[\s*†‡§¤#]+$/, "") : "";
    const bgm = ((g.rowAttrs[k] || "") + " " + (tc.attrs || "")).match(/background(?:-color)?\s*:\s*#?([0-9a-f]{6}|[0-9a-f]{3})\b/i);
    const bg = bgm ? bgm[1].toLowerCase() : "";
    const highlight = /^(eedd82|ffd700|faeb86|ffff99|fafad2|ccccff|b0c4de|ffdead|b6fcb6|daa520)$/.test(bg);
    const names = (i) => (i > -1 && row[i] && row[i] !== tc ? splitNames(row[i].text).filter((x) => !/\[\[|\]\]|\{\{/.test(x)) : []);
    films.push({
      t,
      o: o && o !== t ? o : "",
      wp: firstLink(tc.text),
      dir: names(di),
      dop: pi > -1 ? names(pi) : undefined,
      c: ci > -1 && row[ci] ? clean(row[ci].text) : "",
      note: note || undefined,
      hl: highlight || undefined,
      bg: bg || undefined,
    });
  });
  return films.filter((f, i, a) => a.findIndex((x) => x.t === f.t) === i);
}

/** Danh sách giải dạng gạch đầu dòng: "* [[Palme d'Or]]: ''[[Film]]'' by [[Name]]". */
export function awardsFromBullets(wt) {
  const out = [];
  let parent = "", ctx = "";
  for (const raw of String(wt).split("\n")) {
    const m = raw.match(/^(\*+)\s*(.*)$/);
    if (!m) {
      // Unlabeled bullets take the label of the heading, ";term" or bold line above them
      const h = raw.match(/^(={2,6})\s*(.+?)\s*\1\s*$/) || raw.match(/^\s*;\s*(.+)$/) || raw.match(/^\s*'''([^']+?)'''\s*:?\s*$/);
      if (h) { ctx = clean(h[2] ?? h[1]).replace(/[:\s]+$/, ""); parent = ""; }
      continue;
    }
    const level = m[1].length;
    let line = stripRefs(m[2]).replace(/'''(?!')/g, "");
    const ci = indexTop(line, ":");
    let label = "", rest = line;
    if (ci > -1 && !/^\s*''/.test(line.slice(0, ci))) {
      label = clean(line.slice(0, ci));
      rest = line.slice(ci + 1);
    }
    if (level === 1) parent = label || parent;
    if (!label) label = level > 1 && parent ? parent : ctx;
    if (!label) continue;
    const films = [...rest.matchAll(/''(?!')(.+?)''(?!')/g)].map((x) => clean(x[1])).filter(Boolean);
    const who = clean(rest.replace(/''(?!')(.+?)''(?!')/g, " ").replace(/\b(by|for|in)\b/gi, " ").replace(/[()]/g, " ").replace(/\s[–—-]\s/g, " "));
    if (!films.length && !who) continue;
    out.push({ a: label.replace(/[:\s]+$/, ""), films, who });
  }
  return out;
}

// Index of the "}}" that closes a template whose "{{" came before `from` (nested templates skipped), or -1.
function templateEnd(s, from) {
  let d = 1;
  for (let i = from; i < s.length - 1; i++) {
    if (s[i] === "{" && s[i + 1] === "{") { d++; i++; }
    else if (s[i] === "}" && s[i + 1] === "}") { d--; if (!d) return i; i++; }
  }
  return -1;
}
// Nominee bullets of one category. The winner is set in bold, or marked with ‡ / {{double dagger}} / {{blue ribbon}}.
function gridItems(body) {
  const items = [];
  for (const raw of String(body).split("\n")) {
    const m = raw.match(/^\s*(\*+)\s*(.*)$/);
    if (!m) continue;
    let txt = stripRefs(m[2]);
    const winner = /'''|‡|\{\{\s*(double[ -]?dagger|blue ribbon|won)\b/i.test(txt);
    txt = txt.replace(/\{\{\s*(double[ -]?dagger|blue ribbon|won)\b[^}]*\}\}/gi, "").replace(/‡/g, "");
    const plain = txt.replace(/'''(?!')/g, "");
    const films = [...plain.matchAll(/''(?!')(.+?)''(?!')/g)].map((x) => clean(x[1])).filter(Boolean);
    const who = clean(plain.replace(/''(?!')(.+?)''(?!')/g, " ").replace(/\s[–—-]\s/g, " "));
    const link = firstLink(plain.match(/''(?!')(.+?)''(?!')/)?.[1] || "");
    if (films.length || who) items.push({ films, who, winner, wp: link });
  }
  return items;
}
// Cells of a table row: [{head, text}]; "!!" and "||" separate cells written on one line.
function rowCells(row) {
  const cells = [];
  for (const line of row.split("\n")) {
    if (/^\s*!/.test(line)) for (const c of splitTop(line.replace(/^\s*!/, ""), "!!")) cells.push({ head: true, text: c });
    else if (/^\s*\|(?![-}+])/.test(line)) {
      const body = line.replace(/^\s*\|/, "");
      for (const c of splitTop(body, "||")) cells.push({ head: false, text: c });
    }
    else if (cells.length) cells[cells.length - 1].text += "\n" + line;
  }
  return cells;
}
// Label of a header cell: "{{Award category|colour|[[…|Best Film]]}}" or "style=… | [[…|Best Film]]"
function headLabel(c) {
  const k = c.search(/\{\{\s*Award category\s*\|/i);
  if (k > -1) { const e = templateEnd(c, k + 2); return clean(splitTop(c.slice(k + 2, e < 0 ? c.length : e), "|").slice(2).join("|")); }
  const parts = splitTop(c.split("\n")[0], "|");
  return clean(parts[parts.length - 1]);
}
// A cell's value without its attributes ("style=… | value")
function cellValue(t) { const p = splitTop(t, "|"); return p.length > 1 && /=/.test(p[0]) && !/\[\[|''/.test(p[0]) ? p.slice(1).join("|") : t; }

/** Categories and nominees on an awards page (Academy Awards, BAFTA, Emmys, Golden Horse, ASC…):
 *  [{a: category, items: [{films, who, winner, wp}]}]. Reads the usual layouts: a {{Award category}} cell over its
 *  nominee list; a row of header cells over a row of nominee lists; or a table per category under its own heading,
 *  the winner's row coloured or bold (European Film Awards). */
export function awardsFromGrid(wt) {
  wt = String(wt);
  const out = [];
  const add = (a, items) => { if (a && items.length && !out.some((g) => g.a === a)) out.push({ a, items }); };
  // 1. {{Award category|colour|Name}} followed by its bullets in the same cell
  const re = /\{\{\s*Award category\s*\|/gi;
  let m;
  while ((m = re.exec(wt))) {
    const end = templateEnd(wt, m.index + 2);
    if (end < 0) break;
    const label = clean(splitTop(wt.slice(m.index + 2, end), "|").slice(2).join("|"));
    add(label, gridItems(wt.slice(end + 2).split(/\n\s*[|!]/)[0]));
  }
  // 2. A row of header cells over a row of nominee cells, paired column by column
  for (const table of wt.split(/^\s*\{\|/m).slice(1)) {
    const rows = table.split(/^\s*\|\}/m)[0].split(/^\s*\|-.*$/m).map(rowCells);
    for (let r = 0; r + 1 < rows.length; r++) {
      const heads = rows[r];
      if (!heads.length || !heads.every((c) => c.head || (/\{\{\s*Award category/i.test(c.text) && !/^\s*\*/m.test(c.text)))) continue;
      const next = rows[r + 1];
      if (!next.some((c) => /^\s*\*/m.test(c.text))) continue;
      heads.forEach((h, k) => { if (next[k]) add(headLabel(h.text), gridItems(cellValue(next[k].text))); });
    }
  }
  if (out.length >= 3) return out;
  // 3. One table per category under its heading; the winner's row is coloured or bold
  const secs = [...wt.matchAll(/^(={2,6})\s*(.+?)\s*\1\s*$/gm)];
  secs.forEach((h, i) => {
    const body = wt.slice(h.index + h[0].length, i + 1 < secs.length ? secs[i + 1].index : wt.length);
    const t = body.indexOf("{|");
    if (t < 0) return;
    const rows = body.slice(t).split(/^\s*\|\}/m)[0].split(/^\s*\|-.*$/m).map(rowCells).filter((r) => r.length && !r.every((c) => c.head));
    const items = rows.map((r) => {
      const winner = r.some((c) => /background|'''/i.test(c.text));
      const vals = r.map((c) => cellValue(c.text));
      const films = vals.flatMap((v) => [...v.replace(/'''(?!')/g, "").matchAll(/''(?!')(.+?)''(?!')/g)].map((x) => clean(x[1]))).filter(Boolean).slice(0, 1);
      const who = vals.filter((v) => !/''/.test(v.replace(/'''(?!')/g, ""))).map(clean).filter(Boolean).join(", ");
      const link = firstLink(vals.find((v) => /''/.test(v)) || "");
      return { films, who, winner, wp: link };
    }).filter((x) => x.films.length || x.who);
    if (items.length >= 2 && !/^(references|see also|nominations and wins|multiple|wins by|by network|by program)/i.test(h[2])) add(clean(h[2]), items);
  });
  return out;
}

/** The first {{Infobox …}} block (without the outer braces), or "". */
export function infoboxBlock(wt) {
  const s = String(wt);
  const start = s.search(/\{\{\s*Infobox/i);
  if (start < 0) return "";
  let depth = 0, end = s.length;
  for (let i = start; i < s.length; i++) {
    if (s.startsWith("{{", i)) { depth++; i++; }
    else if (s.startsWith("}}", i)) { depth--; i++; if (!depth) { end = i + 1; break; } }
  }
  return s.slice(start + 2, end - 2);
}

/** One infobox field (e.g. cinematography) as a list of names. */
// Company names can contain "&", commas and "and". Keep each list item intact.
export function productionCompanies(wt) {
  const box = infoboxBlock(wt);
  if (!box) return [];
  for (const part of splitTop(box, "|")) {
    const m = /^\s*(?:production[ _]compan(?:y|ies)|studio|company)\s*=([\s\S]*)$/i.exec(part);
    if (!m) continue;
    let raw = stripRefs(m[1]).trim();
    if (raw.startsWith("{{") && raw.endsWith("}}")) {
      const [type,...args] = splitTop(raw.slice(2,-2),"|");
      if (LIST_TPL.test(type.trim())) raw = args.filter(a => !/^\s*[a-z_ ]+=/i.test(a)).join("\n*");
    }
    const names = raw.split(/<br\s*\/?\s*>|(?:^|\n)\s*\*+/i).map(clean)
      .filter(n => n && n.length < 120 && !/^(?:n\/a|none|unknown|tba|–|—)$/i.test(n));
    if (names.length) return [...new Set(names)];
  }
  return [];
}

export function infoboxField(wt, field) {
  const box = infoboxBlock(wt);
  if (!box) return [];
  for (const part of splitTop(box, "|")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    if (part.slice(0, eq).trim().toLowerCase() !== field) continue;
    return [...new Set(splitNames(part.slice(eq + 1)))].slice(0, 6);
  }
  return [];
}

/** Festival dates from the infobox: {{Start date|…}}/{{End date|…}}, {{Date range|…}}, or "12–23 May 2026". */
const MONTHS = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };
export function infoboxDates(wt) {
  const s = stripRefs(infoboxBlock(wt) || String(wt));
  const pad = (n) => String(n).padStart(2, "0");
  const ymd = (a) => (a.length >= 3 && a[0] > 1900 && a[1] >= 1 && a[1] <= 12 && a[2] >= 1 && a[2] <= 31 ? a[0] + "-" + pad(a[1]) + "-" + pad(a[2]) : "");
  let start = "", end = "";
  for (const m of s.matchAll(/\{\{\s*(start date|end date|date range|start and end dates|dts|film date)\s*\|([^{}]*)\}\}/gi)) {
    const nums = m[2].split("|").map((x) => x.trim()).filter((x) => /^\d{1,4}$/.test(x)).map(Number);
    const kind = m[1].toLowerCase();
    if (kind === "date range" || kind === "start and end dates") {
      start ||= ymd(nums.slice(0, 3));
      end ||= ymd(nums.slice(3, 6));
    } else if (kind === "end date") end ||= ymd(nums);
    else if (!start) start = ymd(nums);
    else end ||= ymd(nums);
  }
  if (start) return { start, end: end || start };
  const line = (s.match(/\|\s*(?:date|dates|festival[ _]dates?)\s*=([^\n|]+)/i) || [])[1] || "";
  const t = clean(line);
  const mo = (x) => MONTHS[String(x).toLowerCase()];
  let m = t.match(/(\d{1,2})\s*[–-]\s*(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/);
  if (m && mo(m[3])) return { start: m[4] + "-" + pad(mo(m[3])) + "-" + pad(m[1]), end: m[4] + "-" + pad(mo(m[3])) + "-" + pad(m[2]) };
  m = t.match(/([A-Za-z]+)\s+(\d{1,2})\s*[–-]\s*(\d{1,2}),?\s+(\d{4})/);
  if (m && mo(m[1])) return { start: m[4] + "-" + pad(mo(m[1])) + "-" + pad(m[2]), end: m[4] + "-" + pad(mo(m[1])) + "-" + pad(m[3]) };
  m = t.match(/(\d{1,2})\s+([A-Za-z]+)\s*[–-]\s*(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/);
  if (m && mo(m[2]) && mo(m[4])) return { start: m[5] + "-" + pad(mo(m[2])) + "-" + pad(m[1]), end: m[5] + "-" + pad(mo(m[4])) + "-" + pad(m[3]) };
  m = t.match(/([A-Za-z]+)\s+(\d{1,2})\s*[–-]\s*([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})/);
  if (m && mo(m[1]) && mo(m[3])) return { start: m[5] + "-" + pad(mo(m[1])) + "-" + pad(m[2]), end: m[5] + "-" + pad(mo(m[3])) + "-" + pad(m[4]) };
  return null;
}

/** Film line-up written as a bulleted list: "* ''Title'', Director (Country)" or "* ''Title'' by Director". */
export function filmsFromList(wt) {
  const films = [];
  for (const raw of String(wt).split("\n")) {
    const m = raw.match(/^\*+\s*(.*)$/);
    if (!m) continue;
    const line = stripRefs(m[1]).replace(/'''(?!')/g, "").trim();
    const tm = line.match(/^''(?!')(.+?)''(?!')/);
    if (!tm) continue;
    const t = clean(tm[1]).replace(/[\s*†‡§¤#]+$/, "");
    if (!t || t.length > 160) continue;
    let rest = line.slice(tm.index + tm[0].length).trim();
    let o = "";
    const om = rest.match(/^\(([^()]+)\)\s*,?/);
    if (om && !/\d{4}/.test(om[1])) { o = clean(om[1]); rest = rest.slice(om[0].length).trim(); }
    rest = rest.replace(/^[,:–—-]\s*/, "").replace(/^(?:dir\.|directed by|director|by)\s+/i, "");
    let dir = [], c = "", info = "";
    const pm = rest.match(/^(.*?),?\s*\(([^()]*)\)\s*$/);
    if (pm) { dir = splitNames(pm[1]); c = clean(pm[2]); }
    else if (/^\s*$/.test(rest)) { /* title only */ }
    else info = clean(rest); // "Director, Country, Country": can't tell names from countries, keep as written
    films.push({ t, o: o && o !== t ? o : "", wp: firstLink(tm[1]), dir, c, info: info || undefined });
  }
  return films.filter((f, i, a) => a.findIndex((x) => x.t === f.t) === i);
}

// ---------- Genre from the film article's first sentence: "… is a 2026 South Korean science fiction action film" ----------
// Longer phrases are matched first, so "psychological thriller" is not also counted as "thriller".
const GENRES = [
  ["science fiction", "Science fiction"], ["sci-fi", "Science fiction"], ["comedy-drama", "Comedy-drama"], ["comedy drama", "Comedy-drama"],
  ["black comedy", "Black comedy"], ["dark comedy", "Black comedy"], ["romantic comedy", "Romantic comedy"], ["psychological thriller", "Psychological thriller"],
  ["psychological horror", "Psychological horror"], ["folk horror", "Folk horror"], ["body horror", "Body horror"], ["neo-noir", "Neo-noir"], ["film noir", "Film noir"],
  ["coming-of-age", "Coming-of-age"], ["coming of age", "Coming-of-age"], ["martial arts", "Martial arts"], ["legal drama", "Legal drama"], ["period drama", "Period drama"],
  ["historical drama", "Historical drama"], ["crime drama", "Crime drama"], ["war drama", "War drama"], ["family drama", "Family drama"], ["teen drama", "Teen drama"],
  ["sports drama", "Sports drama"], ["romantic drama", "Romantic drama"], ["psychological drama", "Psychological drama"], ["political drama", "Political drama"],
  ["erotic thriller", "Erotic thriller"], ["political thriller", "Political thriller"], ["crime thriller", "Crime thriller"], ["action thriller", "Action thriller"],
  ["mystery thriller", "Mystery thriller"], ["horror comedy", "Horror comedy"], ["action comedy", "Action comedy"], ["road movie", "Road movie"], ["road film", "Road movie"],
  ["found footage", "Found footage"], ["essay film", "Essay film"], ["post-apocalyptic", "Post-apocalyptic"], ["docudrama", "Docudrama"], ["documentary", "Documentary"],
  ["mockumentary", "Mockumentary"], ["animated", "Animation"], ["animation", "Animation"], ["melodrama", "Melodrama"], ["drama", "Drama"], ["comedy", "Comedy"],
  ["thriller", "Thriller"], ["horror", "Horror"], ["fantasy", "Fantasy"], ["action", "Action"], ["adventure", "Adventure"], ["crime", "Crime"], ["mystery", "Mystery"],
  ["war", "War"], ["western", "Western"], ["musical", "Musical"], ["biographical", "Biographical"], ["biopic", "Biographical"], ["historical", "Historical"],
  ["period", "Period"], ["satirical", "Satire"], ["satire", "Satire"], ["family", "Family"], ["sports", "Sports"], ["political", "Political"], ["erotic", "Erotic"],
  ["experimental", "Experimental"], ["epic", "Epic"], ["slasher", "Slasher"], ["disaster", "Disaster"], ["heist", "Heist"], ["teen", "Teen"], ["anthology", "Anthology"],
  ["superhero", "Superhero"], ["spy", "Spy"], ["wuxia", "Wuxia"], ["monster", "Monster"], ["zombie", "Zombie"], ["supernatural", "Supernatural"], ["silent", "Silent"],
  ["romance", "Romance"], ["romantic", "Romance"], ["psychological", "Psychological"], ["dystopian", "Dystopian"], ["survival", "Survival"], ["noir", "Film noir"], ["short", "Short"],
].sort((a, b) => b[0].length - a[0].length);
const foldLower = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Up to three genres named in the article's first sentence, in the order written. */
export function leadGenres(wt) {
  const text = clean(String(wt ?? "").slice(0, 30000));
  const m = /\b(?:is|was) an? (?:upcoming |unreleased |forthcoming )?([^.;:]{0,220}?)\b(film|movie|feature|documentary|docudrama|mockumentary)\b/i.exec(text);
  if (!m) return [];
  let d = " " + foldLower(m[1] + (/^(film|movie|feature)$/i.test(m[2]) ? "" : " " + m[2])).replace(/\[\d+\]/g, " ") + " ";
  const found = [];
  for (const [term, label] of GENRES) {
    const re = new RegExp("(^|[^a-z0-9])" + term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?=[^a-z0-9]|$)", "g");
    d = d.replace(re, (all, pre, at) => {
      found.push([at, label]);
      return pre + " ".repeat(all.length - pre.length);
    });
  }
  return [...new Set(found.sort((a, b) => a[0] - b[0]).map((x) => x[1]))].slice(0, 3);
}

/** A money field of a film infobox ("budget", "gross") as short text: "$30 million", "€4.2 million". */
const CUR = { "US$": "$", USD: "$", "US dollar": "$", GBP: "£", "£": "£", EUR: "€", "€": "€", INR: "₹", JPY: "¥", "¥": "¥", KRW: "₩", CNY: "CN¥", RMB: "CN¥", AUD: "A$", CAD: "CA$", HKD: "HK$", NZD: "NZ$", BRL: "R$", MXN: "MX$", CHF: "CHF ", SEK: "SEK ", NOK: "NOK ", DKK: "DKK ", PLN: "zł ", RUB: "₽", TRY: "₺", THB: "฿", VND: "₫", IDR: "Rp ", PHP: "₱", ZAR: "R ", NGN: "₦", ARS: "ARS ", CLP: "CLP ", COP: "COP " };
export function infoboxMoney(wt, field) {
  const box = infoboxBlock(wt);
  if (!box) return "";
  for (const part of splitTop(box, "|")) {
    const eq = part.indexOf("=");
    if (eq < 0 || part.slice(0, eq).trim().toLowerCase() !== field) continue;
    let v = stripRefs(part.slice(eq + 1));
    // {{US$|30 million}}, {{GBP|4.2 million|link=yes}}, {{Currency|30 million|USD}}
    v = v.replace(/\{\{\s*currency\s*\|\s*([^|{}]+)\|\s*([A-Z]{3})[^{}]*\}\}/gi, (m, a, c) => (CUR[c] || c + " ") + a.trim());
    v = v.replace(/\{\{\s*(US\$|USD|US dollar|GBP|£|EUR|€|INR|JPY|¥|KRW|CNY|RMB|AUD|CAD|HKD|NZD|BRL|MXN|CHF|SEK|NOK|DKK|PLN|RUB|TRY|THB|VND|IDR|PHP|ZAR|NGN|ARS|CLP|COP)\s*\|\s*([^|{}]+)[^{}]*\}\}/gi, (m, c, a) => (CUR[c] || CUR[c.toUpperCase()] || c + " ") + a.trim());
    // {{estimation}}, {{nowrap|…}} and the like: clean() keeps their text or drops them
    v = clean(v).replace(/\s*\((?:estimated|est\.?|gross|worldwide)\)\s*/gi, " ").replace(/\s+/g, " ").trim();
    v = v.split(/\s*(?:,\s*(?=[^\d])|;)\s*/)[0]; // the first figure when the field lists several
    if (!/\d/.test(v) || v.length > 48) return "";
    return v;
  }
  return "";
}

/** Cameras, lenses and film stocks named in the article's lead and its production/filming sections, as they are
 * written there (no guessing): ["ARRI Alexa 65", "Panavision Ultra Vista", "35 mm film"]. */
const GEAR = [
  /\bARRI(?:FLEX)?\s+(?:Alexa|Amira|Arricam|435|235|416|765)(?:\s+(?:Mini|LF|65|35|XT|SXT|Plus|Studio|2|Xtreme))*\b/gi,
  /\bAlexa(?:\s+(?:Mini|LF|65|35|XT|SXT|Plus|Studio))+\b/g,
  /\bRED\s+(?:V-Raptor|Monstro|Komodo|Helium|Dragon|Epic|Weapon|Gemini|Ranger|One)(?:\s+(?:8K|6K|VV|XL|X|MX))*\b/g,
  /\bSony\s+(?:Venice(?:\s+2)?|FX[369]|FX30|F55|F65|Burano|CineAlta)\b/gi,
  /\bBlackmagic\s+(?:URSA(?:\s+Mini)?(?:\s+Pro)?(?:\s+12K|\s+4\.6K|\s+Cine)?|Pocket Cinema Camera(?:\s+[46]K)?)\b/gi,
  /\bCanon\s+(?:EOS\s+)?C(?:70|100|200|300|400|500)(?:\s+Mark\s+(?:II|III))?\b/g,
  /\bPanavision\s+(?:Millennium\s+DXL2?|DXL2?|Panaflex\s+\w+|Millennium\s+XL2?|Ultra Vista|Sphero\s*65|System\s*65|Primo(?:\s+\w+)?|C-series|E-series|T-series|anamorphic(?:\s+lenses)?)\b/gi,
  /\bUltra Panavision 70\b|\bVistaVision\b|\bTechniscope\b|\bIMAX(?:\s+(?:65 ?mm|70 ?mm|MKIV|MSM|film cameras?|cameras?))?\b/g,
  /\bKodak\s+(?:Vision ?3|Vision3|Ektachrome|Double-X|Tri-X|Eastman Double-X)(?:\s+\d{3}T?|\s+\d{4})?\b/gi,
  /\b(?:Super\s+)?(?:8|16|35|65|70)\s?mm\s+(?:film|stock|negative|format|celluloid)\b/gi,
  /\bshot on (?:Super\s+)?(?:8|16|35|65|70)\s?mm\b/gi,
  /\bCooke\s+(?:S[4-8](?:\/i)?|Panchro(?:\/i)?(?:\s+Classic)?|Speed Panchro|Anamorphic(?:\/i)?|Varotal)\b/gi,
  /\bZeiss\s+(?:Super Speeds?|Master Primes?|Ultra Primes?|Supreme Primes?|Standard Speeds?|Master Anamorphics?)\b/gi,
  /\bLeica\s+(?:Summilux-C|Summicron-C|Thalia|Summilux|Summicron)\b/gi,
  /\bAng[ée]nieux\s+Optimo(?:\s+\w+)?\b/gi,
  /\bHawk\s+(?:V-Lite|V-Plus|MiniHawk|65)\b/gi,
  /\bCanon\s+K-?35s?\b|\b(?:Super\s+)?Baltars?\b|\bAtlas Orion\b|\bKowa anamorphics?\b|\bLomo\s+(?:anamorphics?|Squarefront|Roundfront)\b/gi,
  /\biPhone\s+\d{1,2}(?:\s+Pro(?:\s+Max)?)?\b/g,
];
const PROD_SECTION = /production|filming|cinematograph|photography|visual style|development|technical|camera|format/i;
// Gear named in plain text (a headline, a snippet, a Wikidata label): the same patterns as gearMentions
export function gearText(text, max = 6) {
  const out = [], seen = new Set();
  for (const re of GEAR) for (const m of String(text || "").matchAll(re)) {
    const v = m[0].replace(/\s+/g, " ").replace(/^shot on /i, "").trim();
    const k = v.toLowerCase().replace(/[\s-]/g, "");
    if (seen.has(k) || [...seen].some((x) => x.includes(k))) continue;
    seen.add(k); out.push(v);
    if (out.length >= max) return out;
  }
  return out;
}
export function gearMentions(wt) {
  const s = String(wt || "");
  // The lead (before the first heading) and the production-type sections
  const parts = [];
  const heads = [...s.matchAll(/^(={2,4})\s*([^=\n]+?)\s*\1\s*$/gm)];
  parts.push(s.slice(0, heads.length ? heads[0].index : s.length));
  heads.forEach((h, i) => { if (PROD_SECTION.test(h[2])) parts.push(s.slice(h.index, i + 1 < heads.length ? heads[i + 1].index : s.length)); });
  const text = clean(parts.join("\n").replace(/\{\{\s*(?:infobox|film date|cite)[\s\S]*?\}\}/gi, " "));
  const out = [], seen = new Set();
  for (const re of GEAR) for (const m of text.matchAll(re)) {
    const v = m[0].replace(/\s+/g, " ").replace(/^shot on /i, "").trim();
    const k = v.toLowerCase().replace(/[\s-]/g, "");
    if (seen.has(k) || [...seen].some((x) => x.includes(k))) continue;
    seen.add(k); out.push(v);
    if (out.length >= 6) return out;
  }
  return out;
}
