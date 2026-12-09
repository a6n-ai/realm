import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { nextAliases } from "./vite/next-aliases";
import { serverActions } from "./vite/server-actions";
import { staticImages } from "./vite/static-images";

const root = fileURLToPath(new URL(".", import.meta.url));

// The Next build inlined NEXT_PUBLIC_*; the browser has no process.env, so inline them here. A build without a site URL
// would bake in the xplorers.life fallback as every canonical and og:url.
export default defineConfig(({ command }) => {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? (command === "build" ? undefined : "http://localhost:3002");
  if (!siteUrl) throw new Error("NEXT_PUBLIC_SITE_URL is required for vite build (deploy-worker.yml sets it from site-url)");
  const authUrl = process.env.NEXT_PUBLIC_BETTER_AUTH_URL ?? (command === "build" ? "" : siteUrl);
  return {
  define: {
    "process.env.NEXT_PUBLIC_SITE_URL": JSON.stringify(siteUrl),
    "process.env.NEXT_PUBLIC_BETTER_AUTH_URL": JSON.stringify(authUrl),
  },
  resolve: {
    alias: {
      // Before "@", which would match it first.
      "@/lib/runtime/request-cache": fileURLToPath(new URL("./src/shims/request-cache.ts", import.meta.url)),
      "@": root,
      // TanStack's marker, so import protection fails a client build that reaches a server module, as Next did.
      "server-only": "@tanstack/react-start/server-only",
      // @foundry/cloud calls it for waitUntil; the real package throws here because nothing sets its context.
      "@opennextjs/cloudflare": fileURLToPath(new URL("./lib/runtime/cloudflare-context.ts", import.meta.url)),
      // The app and shared packages keep their next/* imports; lib/web answers them.
      ...nextAliases(new URL(".", import.meta.url)),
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
    serverActions(),
    staticImages(),
    tailwindcss(),
    cloudflare({ viteEnvironment: { name: "ssr" }, configPath: "./wrangler.production.jsonc" }),
    tanstackStart({ router: { codeSplittingOptions: { defaultBehavior: [["component"], ["pendingComponent"], ["errorComponent"], ["notFoundComponent"]] } } }),
    react(),
  ],
};
});
