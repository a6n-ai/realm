import { defineConfig } from "vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Console is a linked source package: optimizing its subpaths separately duplicates the router context.
const optimizeDeps = { exclude: ["@foundry/console"] };

export default defineConfig({
  optimizeDeps,
  // The top-level setting reaches only the browser; the Worker's SSR environment optimizes on its own.
  environments: { ssr: { optimizeDeps } },
  plugins: [tailwindcss(), cloudflare({ viteEnvironment: { name: "ssr" } }), tanstackStart(), react()],
});
