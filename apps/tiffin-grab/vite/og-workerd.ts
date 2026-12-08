import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

// next/og in the TanStack build. Its index pulls react-server-dom-webpack/static, which Vite cannot resolve, so the edge
// bundle is used directly. That bundle does two things a Worker forbids or Vite cannot read: it imports its wasm with
// "?module", and it fetches a fallback font while it loads. The card passes its own fonts, so the fallback is not needed.
const EDGE = fileURLToPath(new URL("../node_modules/next/dist/compiled/@vercel/og/index.edge.js", import.meta.url));

export function patchOgEdge(code: string): string {
  const out = code
    .replace(/from "\.\/(yoga|resvg)\.wasm\?module"/g, 'from "./$1.wasm"')
    .replace(/var fallbackFont = fetch\(\s*new URL\("\.\/Geist-Regular\.ttf", import\.meta\.url\)\s*\)\.then\(\(res\) => res\.arrayBuffer\(\)\);/, "var fallbackFont = Promise.resolve(new ArrayBuffer(0));");
  if (out.includes("?module") || out.includes("Geist-Regular.ttf") || !out.includes("fallbackFont = Promise.resolve")) throw new Error("og-workerd: next/og changed, re-check the patch");
  return out;
}

export function ogWorkerd(): Plugin {
  return {
    name: "tiffin-og-workerd",
    applyToEnvironment: (env) => env.name === "ssr",
    enforce: "pre",
    resolveId: (id) => (id === "next/og" ? EDGE : null),
    transform: (code, id) => (id.split("?")[0] === EDGE ? patchOgEdge(code) : null),
  };
}
