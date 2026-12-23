// Copies every https picture staff linked (dishes, plans, promotions) into the gharka-files bucket and points the
// row at the copy. Dry run unless --apply; local unless --remote (an owner runs that; agents never do).
// Rows already on /api/files/ and rows whose link no longer returns an image are left as they are.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { keyFor, MAX_BYTES, sniff, TARGETS, updateSql } from "./lib/migrate-images.ts";
import { wrangler } from "./lib/run.ts";

const { values } = parseArgs({ options: { apply: { type: "boolean" }, remote: { type: "boolean" } } });
const where = values.remote ? "--remote" : "--local";
const dir = mkdtempSync(join(tmpdir(), "gharka-images-"));

const d1 = (sql: string) => wrangler(["d1", "execute", "gharka", where, "--json", "--command", sql], true);
const rows = (table: string, column: string) =>
  (JSON.parse(d1(`SELECT id, ${column} AS url FROM ${table} WHERE ${column} LIKE 'https://%'`)) as { results: { id: string; url: string }[] }[])[0]?.results ?? [];

async function download(url: string): Promise<{ bytes: Uint8Array; mime: string; ext: string; name: string } | string> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) return `HTTP ${res.status}`;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length > MAX_BYTES) return "over 5 MB";
    const type = sniff(bytes);
    return type ? { bytes, ...type, name: new URL(url).pathname.split("/").pop() || `image.${type.ext}` } : "not an image";
  } catch (err) {
    return err instanceof Error ? err.message : "failed";
  }
}

let moved = 0;
let skipped = 0;
for (const t of TARGETS) {
  for (const row of rows(t.table, t.column)) {
    const got = await download(row.url);
    if (typeof got === "string") {
      console.log(`SKIP  ${t.table} ${row.id}  ${row.url}  (${got})`);
      skipped += 1;
      continue;
    }
    const key = keyFor(t.area, got.name);
    console.log(`${values.apply ? "MOVE" : "WOULD"}  ${t.table} ${row.id}  ${row.url}  ->  /api/files/${key}`);
    if (!values.apply) continue;
    const file = join(dir, key.replaceAll("/", "_"));
    writeFileSync(file, got.bytes);
    wrangler(["r2", "object", "put", `gharka-files/${key}`, "--file", file, "--content-type", got.mime, where]);
    d1(updateSql(t, row.id, row.url, `/api/files/${key}`));
    moved += 1;
  }
}
console.log(values.apply ? `Moved ${moved}, skipped ${skipped}.` : `Dry run (${where}). Add --apply to copy. Skipped ${skipped}.`);
