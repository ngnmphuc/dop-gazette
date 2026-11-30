#!/usr/bin/env node
// Adds or removes a watchlist name from a GitHub issue opened by the repo owner
// (the site's "Add a cinematographer" form opens a pre-filled issue).
// Input: TITLE and BODY environment variables. Output: changed, message, reply in $GITHUB_OUTPUT.
//   Title "Add DoP: <name>"    body from .github/ISSUE_TEMPLATE/add-dop.yml (Name, Other spellings, Note)
//   Title "Remove DoP: <name>" body from .github/ISSUE_TEMPLATE/remove-dop.yml (Name)
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readJSON, norm, slug, hash } from "./lib/util.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FILE = path.join(ROOT, "data", "watchlist.json");
const title = String(process.env.TITLE || "").trim();
const body = String(process.env.BODY || "");

// Issue-form bodies are "### Label\n\nvalue" blocks; "_No response_" means empty.
function fields(text) {
  const out = {};
  for (const block of text.split(/^###\s+/m).slice(1)) {
    const nl = block.indexOf("\n");
    const label = block.slice(0, nl < 0 ? undefined : nl).trim().toLowerCase();
    // Form inputs are single-line: keep the first line only (ignores footers some tools append)
    const value = (nl < 0 ? "" : block.slice(nl + 1)).split("\n").map((l) => l.trim()).find(Boolean) || "";
    out[label] = value === "_No response_" || /^-{3,}$/.test(value) ? "" : value;
  }
  return out;
}
const pick = (f, re) => Object.entries(f).find(([k]) => re.test(k))?.[1] || "";
const clean = (s) => String(s || "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim();

async function output(changed, message, reply) {
  const out = process.env.GITHUB_OUTPUT;
  const text = `changed=${changed}\nmessage=${message.replace(/\n/g, " ")}\nreply<<REPLY_EOF\n${reply}\nREPLY_EOF\n`;
  if (out) await fs.appendFile(out, text);
  else process.stdout.write(text);
}

const f = fields(body);
const mode = /^remove dop/i.test(title) ? "remove" : /^add dop/i.test(title) ? "add" : "";
const name = clean(pick(f, /^name/) || title.replace(/^(add|remove) dop\s*:?\s*/i, ""));
const hints = clean(pick(f, /spelling|hint/))
  .split(/\s*[,;\n]\s*/)
  .map((h) => h.trim())
  .filter((h) => h && h.length <= 60 && h !== name)
  .slice(0, 8);
const note = clean(pick(f, /^note/)).slice(0, 200);

const wl = await readJSON(FILE, null);
if (!wl || !Array.isArray(wl.names)) {
  await output(false, "", "Could not read data/watchlist.json, nothing changed.");
  process.exit(0);
}
if (!mode || name.length < 3 || name.length > 60 || /https?:|www\.|@/.test(name)) {
  await output(false, "", `Nothing changed: the title must start with "Add DoP:" or "Remove DoP:" followed by a name of 3 to 60 characters (got "${name}").`);
  process.exit(0);
}

const key = norm(name);
const id = slug(name) || "dop-" + hash(name, 8);
const same = (n) => n.id === id || norm(n.name) === key || (n.hints || []).some((h) => norm(h.replace(/^[a-z]{2}(-[A-Za-z]{2})?:/, "")) === key);
const found = wl.names.find(same);

async function save() {
  const { names, ...head } = wl;
  await fs.writeFile(FILE, JSON.stringify(head).slice(0, -1) + ',"names":[\n' + names.map((n) => JSON.stringify(n)).join(",\n") + "\n]}\n");
}

if (mode === "add") {
  if (found) {
    await output(false, "", `**${found.name}** is already in the watchlist (${wl.names.length} names), nothing changed.`);
  } else {
    wl.names.push({ hints, id, name, note, added: new Date().toISOString().slice(0, 10) });
    wl.names.sort((a, b) => a.id.localeCompare(b.id));
    await save();
    await output(
      true,
      `Watchlist: add ${name}`,
      `Added **${name}** to the watchlist (now ${wl.names.length} names)${hints.length ? ", other spellings: " + hints.join(", ") : ""}.\n\nA gather run starts now and searches this name first; stories show up on the site in a few minutes when there are any. Remove it any time from the Watchlist page.`
    );
  }
} else {
  if (!found) {
    await output(false, "", `**${name}** is not in the watchlist, nothing changed.`);
  } else {
    wl.names = wl.names.filter((n) => n !== found);
    await save();
    await output(true, `Watchlist: remove ${found.name}`, `Removed **${found.name}** from the watchlist (now ${wl.names.length} names). Stories already gathered stay in the archive.`);
  }
}
