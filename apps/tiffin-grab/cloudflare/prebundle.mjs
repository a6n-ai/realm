// wrangler's own minify wraps the server handler so V8 spends about 1 s CPU compiling it on every cold isolate.
// Bundle unminified, minify as plain text, ship with `no_bundle`. See deployment/cloudflare/README.md.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const raw = "cloudflare/dist-raw";
const out = "cloudflare/dist";
rmSync(raw, { recursive: true, force: true });
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const require = createRequire(import.meta.url);
const wranglerPkg = require.resolve("wrangler/package.json");
const wranglerBin = join(dirname(wranglerPkg), "bin/wrangler.js");
execFileSync(process.execPath, [wranglerBin, "deploy", "--dry-run", "-c", "wrangler.bundle.jsonc", "--outdir", raw], {
  stdio: "inherit",
});

// wrangler's own esbuild; no extra dependency.
const esbuild = createRequire(wranglerPkg)("esbuild");
const { code } = esbuild.transformSync(readFileSync(`${raw}/worker.js`, "utf8"), {
  minify: true,
  format: "esm",
  target: "es2022",
  logLevel: "error",
});
// One non-Latin1 character makes V8 hold the whole source as a two-byte string, using most of the 128 MB isolate budget.
// \uXXXX escapes keep it one-byte.
const ascii = code.replace(/[\u0100-\uffff]/g, (c, at) => {
  let slashes = 0;
  while (code[at - 1 - slashes] === "\\") slashes++;
  // `\X` (identity escape) already has its backslash; adding a second would turn it into a literal one.
  return (slashes % 2 ? "u" : "\\u") + c.charCodeAt(0).toString(16).padStart(4, "0");
});
writeFileSync(`${out}/worker.js`, ascii);

for (const f of readdirSync(raw)) if (f !== "worker.js" && f !== "README.md") copyFileSync(`${raw}/${f}`, `${out}/${f}`);
rmSync(raw, { recursive: true, force: true });
