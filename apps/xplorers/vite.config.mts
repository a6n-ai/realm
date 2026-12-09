import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const root = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@": root,
      // TanStack's marker, so import protection fails a client build that reaches a server module, as Next did.
      "server-only": "@tanstack/react-start/server-only",
      // @foundry/cloud calls it for waitUntil; the real package throws here because nothing sets its context.
      "@opennextjs/cloudflare": fileURLToPath(new URL("./lib/runtime/cloudflare-context.ts", import.meta.url)),
    },
  },
  // postcss.config.mjs belongs to the Next build; @tailwindcss/vite does the same job here, so it must not run twice.
  css: { postcss: { plugins: [] } },
  environments: {
    client: {
      build: {
        rolldownOptions: {
          // A name scripts/check-client-bundle.mjs can find the entry by.
          output: { entryFileNames: "assets/entry-[hash].js" },
        },
      },
    },
  },
  plugins: [
    tailwindcss(),
    cloudflare({ viteEnvironment: { name: "ssr" }, configPath: "./wrangler.production.jsonc" }),
    tanstackStart({ router: { codeSplittingOptions: { defaultBehavior: [["component"], ["pendingComponent"], ["errorComponent"], ["notFoundComponent"]] } } }),
    react(),
  ],
});
