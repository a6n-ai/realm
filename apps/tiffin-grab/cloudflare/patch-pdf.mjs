// workerd forbids yoga-layout compiling WebAssembly from base64 at runtime: write a precompiled .wasm and import it by
// absolute path (OpenNext's copy step drops .wasm files). fs.globSync needs Node >= 22.
import { existsSync, globSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const [yogaDir] = globSync(".next/standalone/node_modules/.pnpm/yoga-layout@*/node_modules/yoga-layout/dist");
if (!yogaDir) throw new Error("patch-pdf: yoga-layout not found in .next/standalone (receipt/menu/labels PDFs need it)");
const yogaVersion = JSON.parse(readFileSync(path.join(yogaDir, "../package.json"), "utf8")).version;
if (yogaVersion !== "3.2.1") throw new Error(`patch-pdf: traced yoga-layout is ${yogaVersion}, this shim was written for 3.2.1; re-check load.js`);

const base64 = readFileSync(path.join(yogaDir, "binaries/yoga-wasm-base64-esm.js"), "utf8").match(/base64,([A-Za-z0-9+/=]+)/)?.[1];
if (!base64) throw new Error("patch-pdf: no embedded wasm found; yoga-layout changed, re-check the shim");
const wasmPath = path.resolve("cloudflare/yoga.wasm");
writeFileSync(wasmPath, Buffer.from(base64, "base64"));

const load = path.join(yogaDir, "src/load.js");
if (!existsSync(load)) throw new Error("patch-pdf: load.js missing");
if (!readFileSync(load, "utf8").includes("loadYoga")) throw new Error("patch-pdf: yoga load.js has no loadYoga export; re-check the shim");
writeFileSync(
  load,
  `import wasm from ${JSON.stringify(wasmPath)};
import loadYogaImpl from "../binaries/yoga-wasm-base64-esm.js";
import wrapAssembly from "./wrapAssembly.js";
export async function loadYoga() {
  return wrapAssembly(await loadYogaImpl({
    instantiateWasm(imports, cb) {
      WebAssembly.instantiate(wasm, imports).then((inst) => cb(inst));
      return {};
    },
  }));
}
export * from "./generated/YGEnums.js";
`,
);

// workerd cannot run pdfkit's createRequire font loads: make them static imports, by absolute path
// because OpenNext's copy step omits files nft did not trace.
const [pdfkitCopy] = globSync(".next/standalone/node_modules/.pnpm/pdfkit@*/node_modules/pdfkit/js/pdfkit.node.mjs");
if (!pdfkitCopy) throw new Error("patch-pdf: pdfkit not found");
const pdfkitVersionDir = pdfkitCopy.match(/\.pnpm\/(pdfkit@[^/]+)\//)[1];
const fontsDir = path.resolve("../../node_modules/.pnpm", pdfkitVersionDir, "node_modules/pdfkit/js/standard-fonts");
if (!existsSync(fontsDir)) throw new Error(`patch-pdf: ${fontsDir} missing; pdfkit font dir must match the traced ${pdfkitVersionDir}`);
let src = readFileSync(pdfkitCopy, "utf8");
const names = new Set();
src = src.replace(/require\$1\('#standard-fonts\/(\w+)'\)/g, (_, n) => (names.add(n), `sf_${n}`));
if (names.size !== 14) throw new Error(`patch-pdf: expected 14 standard fonts, found ${names.size}; pdfkit changed`);
const imports = [...names].map((n) => `import sf_${n} from ${JSON.stringify(path.resolve(fontsDir, `${n}.mjs`))};`).join("\n");
writeFileSync(pdfkitCopy, `${imports}\n${src}`);

// @react-email/render imports prettier only for `pretty: true`, never passed here, yet wrangler inlines all of it.
// Stub the external loads and drop the symlink OpenNext builds its require table from.
for (const link of globSync(".next/standalone/apps/*/.next/node_modules/prettier-*")) rmSync(link);
let stubbed = 0;
for (const file of globSync(".next/standalone/apps/*/.next/server/**/*.js")) {
  const before = readFileSync(file, "utf8");
  if (!before.includes("prettier-")) continue;
  const after = before.replace(/\w+\.y\("prettier-[0-9a-f]+[^"]*"\)/g, () => (stubbed++, "({})"));
  if (after !== before) writeFileSync(file, after);
}
// Webpack inlines prettier instead, so there is no external load to stub.
if (!stubbed) {
  const inlined = globSync(".next/standalone/apps/*/.next/server/**/*.js").some((file) => readFileSync(file, "utf8").includes("prettier.io/docs/plugins"));
  if (!inlined) throw new Error("patch-pdf: no prettier loads found in the server chunks; the stub is stale, check whether it is still needed");
}
