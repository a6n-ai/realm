import { expect, test } from "vitest";
import config from "../vite.config.ts?raw";

// Dev only: pre-bundling @foundry/ui subpaths for the SSR environment makes a second router context, and every
// page that reads it falls back to client rendering ("ConsoleRouterProvider is missing"). Client and SSR need the exclude.
test("@foundry/ui is never pre-bundled, for the browser or for SSR", () => {
  expect(config).toMatch(/\boptimizeDeps = \{ exclude: \["@foundry\/ui"\]/);
  // "a > b" pre-bundles b, a dependency of a. What is pre-bundled must not be ours.
  const include = [...(config.match(/include: \[([^\]]*)\]/)?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
  expect(include.filter((d) => d.split(">").pop()!.trim().startsWith("@foundry/"))).toEqual([]);
  expect(config).toMatch(/\boptimizeDeps,/);
  expect(config).toMatch(/environments: \{ ssr: \{ optimizeDeps \} \}/);
});
