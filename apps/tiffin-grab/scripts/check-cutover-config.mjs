// Run by `pnpm start:build:cutover` after the build. The cutover deploys dist/server/wrangler.json, which the Vite plugin
// writes from wrangler.cutover.jsonc; a key it drops (routes, triggers, migrations, workflows) would change the live Worker.
// node scripts/check-cutover-config.mjs
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const parseJsonc = (text) => JSON.parse(text.replace(/("(?:[^"\\]|\\.)*")|\/\/[^\n]*/g, (_m, str) => str ?? "").replace(/,(\s*[}\]])/g, "$1"));

// main and assets are rewritten on purpose; the plugin adds a migrations folder to each D1 database.
const REWRITTEN = ["$schema", "main", "assets"];
const withoutMigrationsDir = (value) => (Array.isArray(value) ? value.map(({ migrations_dir: _dir, ...rest }) => rest) : value);

export function findDrift(source, generated) {
  const drift = Object.keys(source)
    .filter((key) => !REWRITTEN.includes(key))
    .filter((key) => JSON.stringify(key === "d1_databases" ? withoutMigrationsDir(generated[key]) : generated[key]) !== JSON.stringify(source[key]))
    .map((key) => `${key}: the build wrote ${JSON.stringify(generated[key]) ?? "nothing"}, the config says ${JSON.stringify(source[key])}`);
  if (generated.assets?.binding !== source.assets?.binding) drift.push("assets: the binding changed");
  return drift;
}

// Stripe's webhook and the referral card have no TanStack route yet; the cutover waits for both.
export function findUnported(list) {
  return list.map((route) => `${route} is not served by the TanStack build`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = [
    ...findDrift(parseJsonc(readFileSync("wrangler.cutover.jsonc", "utf8")), JSON.parse(readFileSync("dist/server/wrangler.json", "utf8"))),
    ...(process.env.ALLOW_UNPORTED ? [] : findUnported(JSON.parse(readFileSync("src/__tests__/unported-routes.json", "utf8")))),
  ];
  if (problems.length) {
    console.error(`cutover build refused:\n- ${problems.join("\n- ")}`);
    process.exit(1);
  }
}
