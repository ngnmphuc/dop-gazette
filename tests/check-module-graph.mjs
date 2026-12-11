// Repository-wide JavaScript syntax and relative ES-module graph validation.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
const ROOT=process.cwd();
const SKIP=new Set([".git","node_modules"]);
function walk(dir,out=[]){for(const ent of fs.readdirSync(dir,{withFileTypes:true})){if(ent.isDirectory()){if(!SKIP.has(ent.name))walk(path.join(dir,ent.name),out)}else if(/\.(?:mjs|js)$/.test(ent.name))out.push(path.join(dir,ent.name))}return out}
const files=walk(ROOT), errors=[];
for(const file of files){
 const check=spawnSync(process.execPath,["--check",file],{encoding:"utf8"});
 if(check.status!==0)errors.push(file+": "+(check.stderr||check.stdout).trim());
 const src=fs.readFileSync(file,"utf8");
 // check-js intentionally embeds a nonexistent import path as a negative test fixture.
 if(file.endsWith(path.join("tests","check-js.mjs")))continue;
 const re=/(?:\bfrom\s*|\bimport\s*\()\s*["']([^"']+)["']/g;
 for(const m of src.matchAll(re)){
  const spec=m[1];if(!spec.startsWith("."))continue;
  const base=path.resolve(path.dirname(file),spec);
  const candidates=[base,base+".mjs",base+".js",path.join(base,"index.mjs"),path.join(base,"index.js")];
  if(!candidates.some(p=>fs.existsSync(p)))errors.push(file+": unresolved relative import "+spec);
 }
}
console.log("Repository module graph: "+files.length+" JavaScript files checked");
if(errors.length){for(const e of errors)console.error("FAIL "+e);process.exit(1)}
console.log("Repository module graph: syntax and relative imports passed");
