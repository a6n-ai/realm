import { expect, test } from "vitest";
import config from "../vite.config.ts?raw";

// Dev only: pre-bundling @foundry/console subpaths for the SSR environment makes a second router context, and every
// page that reads it falls back to client rendering ("ConsoleRouterProvider is missing"). Client and SSR need the exclude.
test("@foundry/console is never pre-bundled, for the browser or for SSR", () => {
  expect(config).toMatch(/\boptimizeDeps = \{ exclude: \["@foundry\/console"\] \}/);
  expect(config).toMatch(/\boptimizeDeps,/);
  expect(config).toMatch(/environments: \{ ssr: \{ optimizeDeps \} \}/);
});
