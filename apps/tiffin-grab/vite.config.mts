import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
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
      "next/navigation": fileURLToPath(new URL("./src/shims/next-navigation.ts", import.meta.url)),
      "next/server": fileURLToPath(new URL("./src/shims/next-server.ts", import.meta.url)),
      "next/headers": fileURLToPath(new URL("./src/shims/next-headers.ts", import.meta.url)),
      "next/cache": fileURLToPath(new URL("./src/shims/next-cache.ts", import.meta.url)),
      "next/link": fileURLToPath(new URL("./src/shims/next-link.tsx", import.meta.url)),
      "next/image": fileURLToPath(new URL("./src/shims/next-image.tsx", import.meta.url)),
      "next/dynamic": fileURLToPath(new URL("./src/shims/next-dynamic.tsx", import.meta.url)),
      "next/error": fileURLToPath(new URL("./src/shims/next-error.tsx", import.meta.url)),
      "next/font/google": fileURLToPath(new URL("./src/shims/next-font.ts", import.meta.url)),
      "next/font/local": fileURLToPath(new URL("./src/shims/next-font.ts", import.meta.url)),
    },
  },
  // postcss.config.mjs belongs to the Next build; @tailwindcss/vite does the same job here, so it must not run twice.
  css: { postcss: { plugins: [] } },
  plugins: [serverActions(), staticImages(), pdfWorkerd(), tailwindcss(), cloudflare({ viteEnvironment: { name: "ssr" }, configPath: "./wrangler.start.jsonc" }), tanstackStart(), react()],
});
