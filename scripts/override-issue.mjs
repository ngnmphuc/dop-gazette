#!/usr/bin/env node
// Adds a correction to config/overrides.json from a GitHub issue opened by the repo owner (the reader's owner-only
// "Correct this story" link opens it pre-filled). Input: TITLE and BODY environment variables.
// Output: changed, message, reply in $GITHUB_OUTPUT.
//   Title "Fix story: <id>" (id = f + 10 hex digits). Body lines (any subset):
//     type: Interview          (Interview, BTS, Masterclass, Analysis, Podcast, Video, Project, Awards, News)
//     tags: lens, light        (gear, cam, lens, light, color, film, grip, vp; "none" removes them)
//     dops: Name One; Name Two ("none" removes them)
//     hide: yes                (hides the story on the site)
//     why: free text           (kept with the rule)
// A later issue for the same story replaces that story's rule. Nothing else in the file changes.
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = process.env.OVERRIDE_ROOT ? path.resolve(process.env.OVERRIDE_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FILE = path.join(ROOT, "config", "overrides.json");
const KINDS = ["Interview", "BTS", "Masterclass", "Analysis", "Podcast", "Video", "Project", "Awards", "News"];
const TAGS = ["gear", "cam", "lens", "light", "color", "film", "grip", "vp"];
const title = String(process.env.TITLE || "").trim(), body = String(process.env.BODY || "");
const clean = (s) => String(s || "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim();

async function output(changed, message, reply) {
  const text = `changed=${changed}\nmessage=${message.replace(/\n/g, " ")}\nreply<<REPLY_EOF\n${reply}\nREPLY_EOF\n`;
  if (process.env.GITHUB_OUTPUT) await fs.appendFile(process.env.GITHUB_OUTPUT, text); else process.stdout.write(text);
}
const m = /^fix story:\s*(f[0-9a-f]{10})\b/i.exec(title);
if (!m) { await output(false, "", "The title must be `Fix story: f…` (the story id, f followed by 10 hex digits)."); process.exit(0); }
const id = m[1].toLowerCase();
const f = {};
for (const line of body.split("\n")) { const mm = /^\s*[-*]?\s*(type|tags|dops|hide|why)\s*:\s*(.*)$/i.exec(line); if (mm) f[mm[1].toLowerCase()] = clean(mm[2]); }
const rule = { id }, notes = [];
if (f.type) { const k = KINDS.find((x) => x.toLowerCase() === f.type.toLowerCase()); if (k) rule.k = k; else notes.push(`unknown type "${f.type}" ignored`); }
if (f.tags) rule.tg = /^none$/i.test(f.tags) ? [] : f.tags.split(/[,\s]+/).map((t) => t.toLowerCase()).filter((t) => TAGS.includes(t));
if (f.dops) rule.n = /^none$/i.test(f.dops) ? [] : f.dops.split(/\s*[;|]\s*/).map(clean).filter((x) => x.length > 2).slice(0, 10);
if (f.hide && /^(yes|true|1|hide)$/i.test(f.hide)) rule.hidden = true;
if (f.why) rule.why = f.why.slice(0, 300);
if (Object.keys(rule).filter((k) => k !== "id" && k !== "why").length === 0) { await output(false, "", "Nothing to change: add at least one line `type:`, `tags:`, `dops:` or `hide: yes`."); process.exit(0); }
const data = JSON.parse(await fs.readFile(FILE, "utf8").catch(() => '{"items":[]}'));
data.items = (Array.isArray(data.items) ? data.items : []).filter((r) => r.id !== id);
rule.at = new Date().toISOString().slice(0, 10);
data.items.push(rule);
await fs.writeFile(FILE, JSON.stringify(data, null, 2) + "\n");
const what = [rule.k && `type ${rule.k}`, rule.tg && `tags ${rule.tg.join(", ") || "none"}`, rule.n && `DoPs ${rule.n.join("; ") || "none"}`, rule.hidden && "hidden"].filter(Boolean).join(", ");
await output(true, `Correction for ${id}: ${what}`, `Saved in \`config/overrides.json\`: ${what}.${notes.length ? " (" + notes.join("; ") + ")" : ""} It applies from the next gather run and deploy.`);
