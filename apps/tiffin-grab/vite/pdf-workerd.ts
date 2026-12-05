import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

// Makes @react-pdf/renderer work on workerd in the TanStack build, as cloudflare/patch-pdf.mjs does for the Next build.
const WASM = fileURLToPath(new URL("../node_modules/.cache/tiffin-yoga.wasm", import.meta.url));

// yoga-layout compiles its WebAssembly from base64 at run time, which workerd forbids: hand it a precompiled module.
function yogaLoader(loadFile: string, code: string): string {
  const base64 = readFileSync(path.join(path.dirname(loadFile), "../binaries/yoga-wasm-base64-esm.js"), "utf8").match(/base64,([A-Za-z0-9+/=]+)/)?.[1];
  if (!base64 || !code.includes("loadYoga")) throw new Error("pdf-workerd: yoga-layout changed, re-check the patch");
  mkdirSync(path.dirname(WASM), { recursive: true });
  writeFileSync(WASM, Buffer.from(base64, "base64"));
  return `import wasm from ${JSON.stringify(WASM)};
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
`;
}

// pdfkit's browser build (the one workerd resolves) builds a URL from import.meta.url while it loads, and that throws in
// a bundled Worker, taking every route down with it. Only PDF/A output reads the profile, which nothing here asks for.
// It also ships no standard font metrics: @react-pdf/font registers them only in its own browser build.
function pdfkitBrowser(file: string, code: string): string {
  const fonts = readdirSync(path.join(path.dirname(file), "standard-fonts")).filter((f) => f.endsWith(".mjs"));
  const out = code.replace(/new URL\('\.\/data\/sRGB_IEC61966_2_1\.icc', import\.meta\.url\)\.href/, '""');
  if (out === code || fonts.length !== 14 || !code.includes("registerStdFonts")) throw new Error("pdf-workerd: pdfkit changed, re-check the patch");
  const imports = fonts.map((f, i) => `import sf${i} from "./standard-fonts/${f}";`).join("\n");
  return `${out}\n${imports}\nregisterStdFonts(${fonts.map((_, i) => `sf${i}`).join(", ")});\n`;
}

export function patchPdfModule(id: string, code: string): string | null {
  const file = id.split("?")[0]!;
  if (/\/yoga-layout\/dist\/src\/load\.js$/.test(file)) return yogaLoader(file, code);
  if (/\/pdfkit\/js\/pdfkit\.browser\.mjs$/.test(file)) return pdfkitBrowser(file, code);
  return null;
}

// shortcut: `vite dev` pre-bundles dependencies past this transform; only the built Worker is covered until dev needs PDFs.
export function pdfWorkerd(): Plugin {
  return {
    name: "tiffin-pdf-workerd",
    applyToEnvironment: (env) => env.name === "ssr",
    transform: (code, id) => patchPdfModule(id, code),
  };
}
