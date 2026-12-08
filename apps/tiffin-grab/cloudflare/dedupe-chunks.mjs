// Turbopack writes the same server chunk under several names and OpenNext bundles every copy. A server chunk only
// exports a factory array, so a copy can re-export the first file with that content. Run on the standalone output.
import { readFileSync, writeFileSync, globSync } from "node:fs";
import path from "node:path";

const dir = ".next/standalone/apps/tiffin-grab/.next/server/chunks";
const files = globSync(`${dir}/**/*.js`).sort();
if (files.length === 0) throw new Error(`dedupe-chunks: no chunks under ${dir}`);

const SOURCE_MAP = /\n?\/\/# sourceMappingURL=\S+\s*$/;
const first = new Map();
let saved = 0;
let count = 0;
for (const file of files) {
  const raw = readFileSync(file, "utf8");
  // Only factory-array chunks; the runtime and anything else keep their own copy.
  if (!/^\(\(\)=>\{(?:"use strict";)?module\.exports=\[/.test(raw)) continue;
  const body = raw.replace(SOURCE_MAP, "");
  const original = first.get(body);
  if (!original) {
    first.set(body, file);
    continue;
  }
  let rel = path.relative(path.dirname(file), original);
  if (!rel.startsWith(".")) rel = `./${rel}`;
  writeFileSync(file, `module.exports=require(${JSON.stringify(rel)});\n`);
  saved += body.length;
  count++;
}
console.log(`dedupe-chunks: ${count} duplicate chunks now re-export the first copy (${(saved / 1e6).toFixed(1)} MB)`);
