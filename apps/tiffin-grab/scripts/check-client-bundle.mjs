// Fails the TanStack build if server code reached the browser bundle. Run by `pnpm start:build` after `vite build`:
// node scripts/check-client-bundle.mjs dist/client
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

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

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const found = findServerCode(process.argv[2] ?? "dist/client");
  if (found.length) {
    console.error(`server code in the client bundle:\n${found.join("\n")}`);
    process.exit(1);
  }
}
