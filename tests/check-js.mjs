// Static checks of the page code, run in CI before every deploy (no browser, no dependencies):
//   node tests/check-js.mjs [siteDir]
// Fails (exit 1) on:
// - a syntax error in js/*.js, sw.js or an inline <script> of index.html (JSON-LD must parse as JSON);
// - an ES module import that names a file that does not exist, or a name that file does not export;
// - a duplicate export, or a module that is never reached from js/main.js;
// - index.html not loading css/app.css and js/main.js, or the service worker's shell list out of step with js/.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const fails = [];
const fail = (m) => fails.push(m);
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

// 1. Syntax: each module is checked as an ES module, sw.js as a classic script
const mods = fs.readdirSync(path.join(ROOT, "js")).filter((f) => f.endsWith(".js")).sort();
if (!mods.length) fail("no modules in js/");
for (const f of mods) {
  const r = spawnSync(process.execPath, ["--input-type=module", "--check"], { input: read("js/" + f), encoding: "utf8" });
  if (r.status !== 0) fail(`js/${f}: syntax error\n${(r.stderr || "").split("\n").slice(0, 6).join("\n")}`);
}
try { new vm.Script(read("sw.js"), { filename: "sw.js" }); } catch (e) { fail("sw.js: " + e.message); }

// 2. Imports and exports between modules (the modules use one-line `import { a, b } from "./x.js";` and one
//    `export { … };` list each, as written by the split; a different form is reported so this check stays exact)
const exportsOf = {}, importsOf = {};
for (const f of mods) {
  const src = read("js/" + f).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const ex = [];
  for (const m of src.matchAll(/^export\s*\{([^}]*)\}\s*;?\s*$/gm)) ex.push(...m[1].split(",").map((s) => s.trim()).filter(Boolean));
  if (/^export\s+(?!\{)/m.test(src)) fail(`js/${f}: use the export { … } list form`);
  const seen = new Set();
  for (const n of ex) { if (seen.has(n)) fail(`js/${f}: ${n} exported twice`); seen.add(n); }
  exportsOf[f] = seen;
  importsOf[f] = [];
  for (const m of src.matchAll(/^import\s*\{([^}]*)\}\s*from\s*"\.\/([a-z0-9-]+\.js)(?:\?[^"]*)?"\s*;?\s*$/gm)) importsOf[f].push({ from: m[2], names: m[1].split(",").map((s) => s.trim()).filter(Boolean) });
  const all = (src.match(/^import\b.*$/gm) || []).length;
  if (all !== importsOf[f].length) fail(`js/${f}: ${all - importsOf[f].length} import line(s) not in the form import { … } from "./x.js";`);
}
for (const f of mods) for (const im of importsOf[f]) {
  if (!exportsOf[im.from]) { fail(`js/${f}: imports from ./${im.from}, which does not exist`); continue; }
  for (const n of im.names) if (!exportsOf[im.from].has(n)) fail(`js/${f}: imports ${n} from ./${im.from}, which does not export it`);
}
// Every module reachable from main.js
const reach = new Set(), stack = ["main.js"];
while (stack.length) { const f = stack.pop(); if (reach.has(f) || !importsOf[f]) continue; reach.add(f); for (const im of importsOf[f]) stack.push(im.from); }
if (!mods.includes("main.js")) fail("js/main.js is missing");
for (const f of mods) if (!reach.has(f)) fail(`js/${f} is never imported (not reachable from js/main.js)`);

// 3. index.html: entry points and inline scripts
const html = read("index.html");
if (!/<link rel="stylesheet" href="css\/app\.css(\?v=[\w]+)?">/.test(html)) fail("index.html does not load css/app.css");
if (!/<script type="module" src="js\/main\.js(\?v=[\w]+)?"><\/script>/.test(html)) fail("index.html does not load js/main.js as a module");
if (!fs.existsSync(path.join(ROOT, "css", "app.css"))) fail("css/app.css is missing");
for (const m of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
  const attrs = m[1], code = m[2];
  if (/\bsrc=/.test(attrs)) continue;
  if (/application\/ld\+json/.test(attrs)) { try { JSON.parse(code); } catch (e) { fail("index.html: JSON-LD does not parse: " + e.message); } continue; }
  try { new vm.Script(code, { filename: "index.html inline script" }); } catch (e) { fail("index.html inline script: " + e.message); }
}

// 4. Service worker shell list = the modules on disk (offline needs all of them)
const sw = read("sw.js");
const listed = ((/\[((?:\s*"[a-z]+",?)+)\s*\]\.map\(\(m\) => "\.\/js\/"/.exec(sw) || /const MODULES = \[((?:\s*"[a-z]+",?)+)\s*\]/.exec(sw)) || [, ""])[1].match(/[a-z]+/g) || [];
const want = mods.map((f) => f.replace(/\.js$/, ""));
const missing = want.filter((m) => !listed.includes(m)), extra = listed.filter((m) => !want.includes(m));
if (missing.length || extra.length) fail(`sw.js shell list out of step with js/: missing ${missing.join(", ") || "none"}, extra ${extra.join(", ") || "none"}`);
if (!/"\.\/css\/app\.css"/.test(sw)) fail("sw.js shell list does not include css/app.css");

// Workflow files: a plain (unquoted) YAML value with ": " inside is invalid and stops every run of that workflow
// before it starts (a step name "… javascript: URLs …" did, 5 Dec 2026). No YAML parser here: plain scalars after a
// "key: " are scanned for a second ": " or a " #".
{
  const wfDir = path.join(ROOT, ".github", "workflows");
  for (const f of fs.existsSync(wfDir) ? fs.readdirSync(wfDir).filter((x) => /\.ya?ml$/.test(x)) : []) {
    const lines = fs.readFileSync(path.join(wfDir, f), "utf8").split("\n");
    let block = -1; // indentation of a "run: |" block being skipped
    lines.forEach((l, i) => {
      const ind = l.search(/\S/);
      if (block >= 0) { if (ind < 0 || ind > block) return; block = -1; }
      const m = /^(\s*)(?:- )?([\w-]+):[ ](.*)$/.exec(l);
      if (!m) return;
      const v = m[3];
      if (/^[|>]/.test(v)) { block = m[1].length; return; }
      if (/^["'[{]/.test(v) || /^\$\{\{/.test(v)) return;
      const val = v.replace(/\s+#.*$/, "");
      if (/: /.test(val) || /:$/.test(val)) fail(`.github/workflows/${f}:${i + 1}: unquoted value with ": " (invalid YAML): ${l.trim().slice(0, 80)}`);
    });
  }
}
console.log(`JS checks: ${mods.length} modules, ${Object.values(importsOf).reduce((n, a) => n + a.reduce((k, i) => k + i.names.length, 0), 0)} imported names · ${fails.length} failures`);
for (const f of fails) console.log("::error::" + f);
process.exit(fails.length ? 1 : 0);
