import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { nextAliases } from "./vite/next-aliases";
import { pdfWorkerd } from "./vite/pdf-workerd";
import { serverActions } from "./vite/server-actions";
import { staticImages } from "./vite/static-images";

const root = fileURLToPath(new URL(".", import.meta.url));

// The TanStack Start build (Worker `tiffin-grab-start`), beside the Next build in the same app: it shares lib/, db/
// and components/ through the same "@/" alias. Shims for next/* and @opennextjs/cloudflare are added below as they land
// (src/shims, deleted in the final phase).
export default defineConfig({
  resolve: {
    alias: {
      "@": root,
      // Shims for Next and OpenNext APIs, so shared code compiles unchanged (deleted in the final phase).
      "@opennextjs/cloudflare": fileURLToPath(new URL("./src/shims/opennext-cloudflare.ts", import.meta.url)),
      // TanStack's marker, so import protection fails a client build that reaches a server module, as Next did.
      "server-only": "@tanstack/react-start/server-only",
      ...nextAliases(new URL(".", import.meta.url)),
    },
  },
  // postcss.config.mjs belongs to the Next build; @tailwindcss/vite does the same job here, so it must not run twice.
  css: { postcss: { plugins: [] } },
  plugins: [serverActions(), staticImages(), pdfWorkerd(), tailwindcss(), cloudflare({ viteEnvironment: { name: "ssr" }, configPath: "./wrangler.start.jsonc" }), tanstackStart(), react()],
});
