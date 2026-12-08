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

// The TanStack Start build (Worker `tiffin-grab-start`), beside the Next build in the same app: it shares lib/, db/
// and components/ through the same "@/" alias. Shims for next/* and @opennextjs/cloudflare are added below as they land
// (src/shims, deleted in the final phase).
export default defineConfig({
  resolve: {
    alias: {
      // Before "@", which would match it first.
      "@/lib/navigation/replace-view-url": fileURLToPath(new URL("./src/shims/replace-view-url.ts", import.meta.url)),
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
  plugins: [serverActions(), staticImages(), pdfWorkerd(), ogWorkerd(), tailwindcss(), cloudflare({ viteEnvironment: { name: "ssr" }, configPath: process.env.TG_CUTOVER ? "./wrangler.cutover.jsonc" : "./wrangler.start.jsonc" }), tanstackStart({
    // pendingComponent is split too: unsplit, every page's skeleton and all it imports travelled with the first script.
    router: { codeSplittingOptions: { defaultBehavior: [["component"], ["pendingComponent"], ["errorComponent"], ["notFoundComponent"]] } },
  }), react()],
});
