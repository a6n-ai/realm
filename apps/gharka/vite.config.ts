import { defineConfig } from "vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { navigationCodeSplitting } from "@foundry/navigation/vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// The admin kit is linked source inside @foundry/ui: optimizing its subpaths separately duplicates the router context.
// Its phone input pulls in CommonJS (prop-types), which only a pre-bundled dependency may be.
const optimizeDeps = { exclude: ["@foundry/ui"], include: ["@foundry/ui > react-phone-number-input", "@foundry/ui > react-phone-number-input/flags"] };

export default defineConfig({
  optimizeDeps,
  // The top-level setting reaches only the browser; the Worker's SSR environment optimizes on its own.
  environments: { ssr: { optimizeDeps } },
  plugins: [tailwindcss(), cloudflare({ viteEnvironment: { name: "ssr" } }), tanstackStart({ router: { codeSplittingOptions: navigationCodeSplitting } }), react()],
});
