// Diffs two compare-analytics outputs, ignoring row order (the queries have no ORDER BY) and id format (internal vs new ids):
//   tsx ... compare-diff.mts <pg.json> <d1.json>
import { readFileSync } from "node:fs";

const [pgFile, d1File] = process.argv.slice(2);
if (!pgFile || !d1File) {
  console.error("usage: compare-diff.mts <pg.json> <d1.json>");
  process.exit(2);
}
const ID = /^(\d{16,19}|[a-z]{3}_[A-Za-z0-9_-]{8,})$/;
const norm = (x: unknown): unknown => {
  if (Array.isArray(x)) return x.map(norm).sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
  if (x && typeof x === "object") return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, norm(v)]));
  return typeof x === "string" && ID.test(x) ? "<id>" : x;
};
const walk = (x: unknown, y: unknown, path: string, out: string[]) => {
  if (x && y && typeof x === "object" && typeof y === "object" && Array.isArray(x) === Array.isArray(y)) {
    if (Array.isArray(x) && x.length !== (y as unknown[]).length) out.push(`${path}: length ${x.length} vs ${(y as unknown[]).length}`);
    for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) walk((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k], `${path}.${k}`, out);
  } else if (x !== y) out.push(`${path}: ${JSON.stringify(x)} vs ${JSON.stringify(y)}`);
};
const pg = JSON.parse(readFileSync(pgFile, "utf8")) as Record<string, unknown>;
const d1 = JSON.parse(readFileSync(d1File, "utf8")) as Record<string, unknown>;
let bad = 0;
for (const key of Object.keys(pg)) {
  const out: string[] = [];
  walk(norm(pg[key]), norm(d1[key]), "", out);
  if (out.length) {
    bad += 1;
    console.log(`## ${key} (${out.length} diffs) ${out[0]}`);
  }
}
console.log(`${Object.keys(pg).length} reports, ${Object.keys(pg).length - bad} equal`);
process.exit(bad ? 1 : 0);
