import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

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
    },
  },
  // postcss.config.mjs belongs to the Next build; @tailwindcss/vite does the same job here, so it must not run twice.
  css: { postcss: { plugins: [] } },
  plugins: [tailwindcss(), cloudflare({ viteEnvironment: { name: "ssr" }, configPath: "./wrangler.start.jsonc" }), tanstackStart(), react()],
});
