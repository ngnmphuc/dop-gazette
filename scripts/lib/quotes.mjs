// A cinematographer's own words on how a picture was made, taken from an interview: short quotations with their source,
// for the films the Techniques tab has no written card for. Rules only, no AI: a sentence is kept when it is inside
// quotation marks (or an answer of a Q&A), stands on its own, and names something concrete: a lamp, a lens, a stock, a
// stop. Never a paraphrase, never more than three short quotations from one article. Tests: tests/test-quotes.mjs.
const TOPICS = [
  ["Lens", /\b(?:lens(?:es|ing)?|anamorphics?|sphericals?|primes?|zooms?|focal lengths?|\d{2,3}\s?mm\b(?! (?:film|stock|negative))|t\/?\d(?:\.\d)?|cooke|zeiss|panavision|hawk|angenieux|ang[ée]nieux|depth of field|wide[- ]angle|telephoto|diopters?)\b/i],
  ["Negative", /\b(?:film stocks?|negative|kodak|ektachrome|vision ?3|(?:super )?(?:8|16|35|65) ?mm (?:film|stock|negative)|on film|celluloid|push(?:ed|ing)? (?:it |the |one|a |two)|pull(?:ed)? processing|cross-process\w*|bleach bypass|film print|print(?:ed)? back|500t|250d|200t|50d|lab)\b/i],
  ["Lighting", /\b(?:lights?|lighting|lit|lamps?|bulbs?|tungsten|hmis?|leds?|skypanels?|softbox(?:es)?|diffusion|bounce[ds]?|muslin|silks?|candle\w*|practicals?|sunlight|daylight|moonlight|backlight|key light|fill|balloons?|fluorescents?|sodium|negative fill|china balls?|windows?)\b/i],
  ["Exposure", /\b(?:expos\w+|under-?expos\w+|over-?expos\w+|stops?|iso|asa|\bei\b|latitude|highlights?|shadows?|contrast|t-?stop|nd filters?)\b/i],
  ["Color", /\b(?:colou?rs?|palette|lut|grad(?:e|ing)|saturat\w+|warm(?:er|th)?|cool(?:er)?|cyan|amber|magenta|hue|monochrome|black[- ]and[- ]white)\b/i],
  ["Format", /\b(?:aspect ratio|\d\.\d{2}:1|4:3|imax|vistavision|large format|65 ?mm|open gate|sensor|widescreen|academy ratio)\b/i],
  ["Movement", /\b(?:handheld|hand-held|steadicam|dolly|crane|technocrane|gimbal|track(?:ing)? shots?|long takes?|oners?|zolly|drone|motion control|push[- ]in|camera (?:moves?|movement|moving))\b/i],
  ["Camera", /\b(?:cameras?|alexa|venice|arricam|arriflex|panaflex|operators?|two cameras|single camera|framing|frames?|compositions?|blocking|coverage)\b/i],
];
const HARD = /\b(?:\d{2,3} ?mm|t\/?\d|\d+ ?k\b|\d+ (?:stops?|asa|iso|feet|foot|perf|lamps?|lights?)|alexa|venice|arri\w*|kodak|ektachrome|vision ?3|cooke|zeiss|panavision|hawk|skypanels?|tungsten|hmis?|sodium|muslin|steadicam|technocrane|dolly|anamorphic|vistavision|imax|under-?expos\w+|over-?expos\w+|push(?:ed|ing)|bounce[ds]?|candle\w*|practicals?|lut|diffusion|softbox\w*|backlight|zoom|handheld|silver retention|bleach bypass|china balls?|negative fill|aspect ratio)\b/ig;
const LEAN = /^(?:and|but|so|because|which|also|then|or|he|she|they|it|its|that|this|those|these|there|here|yes|no|yeah|well|exactly|absolutely|of course|sure|right|thank)\b/i;
const TALK = /\b(?:honou?r|pleasure|blessed|award|oscar|nominat\w+|career|film school|my agent|congratulations|podcast|subscribe|click|cookies?|newsletter|sponsor\w*|proud)\b/i;
export const topicsOf = (s) => TOPICS.filter((t) => t[1].test(s)).map((t) => t[0]).slice(0, 2);
const dec = (s) => String(s).replace(/&nbsp;|&#160;/g, " ").replace(/&amp;/g, "&").replace(/&(?:ldquo|#8220|#x201c);/gi, "“").replace(/&(?:rdquo|#8221|#x201d);/gi, "”").replace(/&(?:lsquo|#8216|#x2018);/gi, "‘").replace(/&(?:rsquo|#8217|#x2019|#39|#x27);/gi, "’").replace(/&quot;/g, '"').replace(/&(?:ndash|#8211);/g, "–").replace(/&(?:mdash|#8212);/g, "—").replace(/&(?:hellip|#8230);/g, "…").replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n)).replace(/&#x([\da-f]+);/gi, (m, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&\w+;/g, " ");
/** The paragraphs of a page's article */
export function paragraphs(html) {
  const s = String(html || "").replace(/<(script|style|nav|footer|aside|form|figcaption|noscript)\b[\s\S]*?<\/\1>/gi, " ");
  return [...s.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map((m) => dec(m[1].replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "")).replace(/[ \t\r\f]+/g, " ").trim()).filter((p) => p.length > 30);
}
const sentences = (s) => String(s).replace(/\s+/g, " ").split(/(?<=[.!?…])\s+(?=["“‘\p{Lu}])/u).map((x) => x.trim()).filter(Boolean);
/** The parts of an article spoken by `name`: quotations beside the surname, and answers that begin with the name */
export function spoken(html, name) {
  const last = String(name).trim().split(/\s+/).at(-1), P = paragraphs(html), out = []; if (!last) return [];
  const own = new RegExp("\\b" + last.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "i"), full = P.join(" ");
  const speaker = new RegExp("^(?:" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "|" + last + "|[A-Z]{2,3})\\s*:\\s*", ""), init = name.split(/\s+/).map((w) => w[0]).join("").toUpperCase();
  let who = false, answer = false;
  for (const p of P) {
    const tag = /^([\p{Lu}][\p{L}.’'-]*(?: [\p{Lu}][\p{L}.’'-]*){0,3}|[A-Z]{2,3})\s*:\s+/u.exec(p);
    if (tag) { answer = own.test(tag[1]) || tag[1] === init; if (answer) out.push(p.replace(speaker, "")); continue; }
    if (answer && !/[“"]/.test(p) && !/\?$/.test(p)) { out.push(p); continue; }
    const q = [...p.matchAll(/[“"]([^”"]{40,900})[”"]/g)].map((m) => m[1]); if (!q.length) continue;
    // A quotation belongs to the last person named as speaking; another speaker in the paragraph makes it unsafe
    const say = [...p.matchAll(/(?:\b(?:says?|said|explains?|explained|notes?|noted|recalls?|recalled|adds?|added|continues?|offers?|admits?|observes?|reveals?|remembers?|reflects?)\s+(?:(?:the |[a-z][a-z-]+ ){0,4}?)((?:[\p{Lu}][\p{L}.’'-]+\s?){1,3}))|((?:[\p{Lu}][\p{L}.’'-]+\s?){1,3})\s?(?:says?|said|explains?|explained|notes?|noted|recalls?|recalled|adds?|added|continues?|offers?|admits?|observes?|reveals?|remembers?|reflects?)\b/gu)].map((m) => (m[1] || m[2]).trim()).filter((n) => !/^(?:He|She|They|I|We|It)$/.test(n));
    if (say.length) { if (say.some((n) => !own.test(n))) { who = say.every((n) => own.test(n)); continue; } who = true; }
    else if (!own.test(p) && !who) continue;
    out.push(...q);
  }
  return full.length ? out : [];
}
/** The best quotations: [{tp: ["Lens"], x: "…"}] */
/** An article about a series: its title or address says so, or it keeps speaking of episodes, seasons, a showrunner */
export function isSeriesPage(head, html) {
  if (/\b(?:tv|season[ -]\d+|(?:limited|tv|television)[ -]series|miniseries|showrunner)\b/i.test(String(head || "").replace(/[-_/]/g, " "))) return true;
  return (paragraphs(html).join(" ").match(/\b(?:episodes?|seasons? (?:\d+|one|two|three|four|five)|showrunners?|the pilot)\b/gi) || []).length >= 4;
}
export function quotesOf(html, name, max = 3) {
  const cand = [];
  for (const part of spoken(html, name)) {
    const S = sentences(part);
    for (let i = 0; i < S.length; i++) for (const n of [1, 2]) {
      const x = S.slice(i, i + n).join(" ").replace(/[,;]$/, ".").trim(); if (S.slice(i, i + n).length < n) continue;
      if (x.length < 70 || x.length > 240 || !/[.!?…]$/.test(x) || !/^[\p{Lu}\d]/u.test(x) || LEAN.test(x) || TALK.test(x) || /\?/.test(x) || /[[\]{}<>|]/.test(x) || /^(?:you|some|most|people|when|if|every\w*|the most)\b/i.test(x) || /\b(?:used|had|put|did|gave) it\b|^[^‘’]*‘[^’]*$/.test(x)) continue;
      const tp = topicsOf(x), hard = new Set((x.match(HARD) || []).map((w) => w.toLowerCase())).size; if (!tp.length || !hard) continue;
      cand.push({ x, tp, i: cand.length, s: hard * 3 + tp.length + (/\d/.test(x) ? 2 : 0) + (/\b(?:we|i) (?:used|shot|lit|built|put|chose|pushed|decided|wanted|had|went|tested|mixed)\b/i.test(x) ? 3 : 0) + (/\b(?:because|so that|to make|which (?:gave|made))\b/i.test(x) ? 1 : 0) - (n - 1) });
    }
  }
  const out = [], used = new Set();
  for (const c of cand.sort((a, b) => b.s - a.s || a.i - b.i)) {
    if (out.length >= max || c.s < 6) break;
    if (out.some((o) => o.x.includes(c.x) || c.x.includes(o.x) || o.x.slice(0, 40) === c.x.slice(0, 40)) || (used.has(c.tp[0]) && cand.some((d) => !used.has(d.tp[0]) && d.s > 5))) continue;
    // Two sentences may share one with a quotation already taken
    if (out.some((o) => sentences(o.x).some((y) => c.x.includes(y)))) continue;
    used.add(c.tp[0]); out.push(c);
  }
  return out.map(({ x, tp }) => ({ tp, x }));
}
