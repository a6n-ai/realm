// A key the Vite plugin drops from dist/server/wrangler.json (routes, triggers, migrations, workflows) would change the live Worker.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const parseJsonc = (text) => JSON.parse(text.replace(/("(?:[^"\\]|\\.)*")|\/\/[^\n]*/g, (_m, str) => str ?? "").replace(/,(\s*[}\]])/g, "$1"));

// main and assets are rewritten on purpose; the plugin adds a migrations folder to each D1 database.
const REWRITTEN = ["$schema", "main", "assets"];
const withoutMigrationsDir = (value) => (Array.isArray(value) ? value.map(({ migrations_dir: _dir, ...rest }) => rest) : value);

export function findDrift(source, generated) {
  const drift = Object.keys(source)
    .filter((key) => !REWRITTEN.includes(key))
    .filter((key) => {
      const own = key === "d1_databases" ? withoutMigrationsDir : (v) => v;
      return JSON.stringify(own(generated[key])) !== JSON.stringify(own(source[key]));
    })
    .map((key) => `${key}: the build wrote ${JSON.stringify(generated[key]) ?? "nothing"}, the config says ${JSON.stringify(source[key])}`);
  if (generated.assets?.binding !== source.assets?.binding) drift.push("assets: the binding changed");
  return drift;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = findDrift(parseJsonc(readFileSync("wrangler.production.jsonc", "utf8")), JSON.parse(readFileSync("dist/server/wrangler.json", "utf8")));
  if (problems.length) {
    console.error(`production build refused:\n- ${problems.join("\n- ")}`);
    process.exit(1);
  }
}
