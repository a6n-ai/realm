import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { nextAliases } from "./vite/next-aliases";
import { ogWorkerd } from "./vite/og-workerd";
import { pdfWorkerd } from "./vite/pdf-workerd";
import { serverActions } from "./vite/server-actions";
import { staticImages } from "./vite/static-images";

const root = fileURLToPath(new URL(".", import.meta.url));

// "@/" reaches lib/, db/ and components/; src/shims stands in for next/* which shared code still imports.
export default defineConfig({
  resolve: {
    alias: {
      // Before "@", which would match it first.
      "@/lib/navigation/replace-view-url": fileURLToPath(new URL("./src/shims/replace-view-url.ts", import.meta.url)),
      "@/lib/runtime/request-cache": fileURLToPath(new URL("./src/shims/request-cache.ts", import.meta.url)),
      "@": root,
      // TanStack's marker, so import protection fails a client build that reaches a server module, as Next did.
      "server-only": "@tanstack/react-start/server-only",
      // @foundry/cloud calls it for waitUntil; the real package throws here because nothing sets its context.
      "@opennextjs/cloudflare": fileURLToPath(new URL("./lib/runtime/cloudflare-context.ts", import.meta.url)),
      ...nextAliases(new URL(".", import.meta.url)),
    },
  },
  // postcss.config.mjs belongs to the Next build; @tailwindcss/vite does the same job here, so it must not run twice.
  css: { postcss: { plugins: [] } },
  environments: {
    client: {
      build: {
        rolldownOptions: {
          output: {
            // A name scripts/check-client-bundle.mjs can find the entry by.
            entryFileNames: "assets/entry-[hash].js",
            // What every first page loads anyway goes into one file. Left apart it was about 280, most of them route files
            // each carrying its own list of files to preload. Only what is already loaded first: no lazy module moves here.
            // Lazy pages otherwise fetch a file per icon. Only icons are grouped: grouping all shared modules by size or by
            // page added 190 kB to 1.6 MB of gzip to a first load.
            codeSplitting: { groups: [{ name: "initial", tags: ["$initial"], priority: 2 }, { name: "icons", priority: 1, test: /lucide-react[\\/]dist[\\/]esm[\\/]icons/, minShareCount: 3 }] },
          },
        },
      },
    },
  },
  plugins: [serverActions(), staticImages(), pdfWorkerd(), ogWorkerd(), tailwindcss(), cloudflare({ viteEnvironment: { name: "ssr" }, configPath: process.env.TG_PRODUCTION ? "./wrangler.production.jsonc" : "./wrangler.start.jsonc" }), tanstackStart({
    // pendingComponent is split too: unsplit, every page's skeleton and all it imports travelled with the first script.
    router: { codeSplittingOptions: { defaultBehavior: [["component"], ["pendingComponent"], ["errorComponent"], ["notFoundComponent"]] } },
  }), react()],
});
