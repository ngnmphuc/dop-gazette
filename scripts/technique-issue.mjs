#!/usr/bin/env node
// Adds technique cards from an "Add technique: …" issue opened by the repo owner (.github/workflows/techniques.yml).
// Input: BODY. Output: changed, message, reply in $GITHUB_OUTPUT.
import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { fields, apply } from "./lib/technique-form.mjs";
const at = (p) => fileURLToPath(new URL("../" + p, import.meta.url));
const data = JSON.parse(await fs.readFile(at("data/techniques.json"), "utf8")), watch = JSON.parse(await fs.readFile(at("data/watchlist.json"), "utf8")).names;
const r = apply(data, watch, fields(process.env.BODY));
const oneLine = (s) => String(s).replace(/\s+/g, " ");
let changed = false, message = "", reply;
if (r.errors) reply = "Nothing was changed:\n\n" + r.errors.map((e) => "- " + oneLine(e).replace(/@/g, "@\u200b")).join("\n") + "\n\nEdit this issue: it is read again after every edit.";
else {
  await fs.writeFile(at("data/techniques.json"), JSON.stringify(r.data, null, 1) + "\n");
  changed = true; message = oneLine(`Techniques: ${r.film} (+${r.added}, from an issue)`);
  reply = `Added ${r.added} technique${r.added > 1 ? "s" : ""} to **${oneLine(r.film)}** (${r.total} on the page). The site shows them after the gather run that starts now.`;
}
const end = "EOF_" + Math.random().toString(36).slice(2);
const text = `changed=${changed}\nmessage=${message}\nreply<<${end}\n${reply}\n${end}\n`;
if (process.env.GITHUB_OUTPUT) await fs.appendFile(process.env.GITHUB_OUTPUT, text); else process.stdout.write(text);
