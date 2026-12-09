// Fails the TanStack build if server code reached the browser bundle, or the first-load script grew. Run by `pnpm start:build` after `vite build`:
// node scripts/check-client-bundle.mjs dist/client
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

// A database client, a connection string, code that reads one of our server secrets, or the server half of a bridged
// action. A secret's name inside page copy ("Set X on the server") is not a read. (BETTER_AUTH_SECRET is not listed:
// Better Auth's own client code names it, reading an empty environment.)
const SECRETS = "(?:INTEGRATIONS_ENCRYPTION_KEY|RELAY_API_KEY|FILES_URL_SIGNING_SECRET)";
const MARKERS = [/drizzle-orm/, /postgres:\/\//, new RegExp(`env\\.${SECRETS}|["'\`]${SECRETS}["'\`]`), /\?impl\b/];

export function findServerCode(dir) {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && /\.(m?js|html)$/.test(e.name))
    .flatMap((e) => {
      const file = join(e.parentPath, e.name);
      const text = readFileSync(file, "utf8");
      return MARKERS.filter((m) => m.test(text)).map((m) => `${file}: ${m.source}`);
    });
}

// Every page downloads the entry and what it imports before anything else. 334 KB when this was set; if a change needs
// more, find what it pulled in before raising the number (a pending component or a barrel import is the usual cause).
export const ENTRY_BUDGET = 370 * 1024;
const STATIC_IMPORT = /(?:\bimport|\bexport)\s*(?:[\w$*{}\s,]*?\bfrom\s*)?"(\.\/[^"]+\.js)"/g;

export function findOverweight(dir, budget = ENTRY_BUDGET) {
  const assets = join(dir, "assets");
  const entries = readdirSync(assets).filter((name) => /^entry-.*\.js$/.test(name));
  if (entries.length !== 1) return `expected one assets/entry-*.js, found ${entries.length}`;
  const seen = new Set(entries);
  let bytes = 0;
  for (const name of seen) {
    const text = readFileSync(join(assets, name), "utf8");
    bytes += gzipSync(text).length;
    for (const [, imported] of text.matchAll(STATIC_IMPORT)) seen.add(join(imported));
  }
  return bytes > budget ? `entry and what it imports: ${Math.round(bytes / 1024)} KB gzipped, budget ${Math.round(budget / 1024)} KB` : null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2] ?? "dist/client";
  const found = findServerCode(dir);
  if (found.length) console.error(`server code in the client bundle:\n${found.join("\n")}`);
  const heavy = findOverweight(dir);
  if (heavy) console.error(heavy);
  if (found.length || heavy) process.exit(1);
}
