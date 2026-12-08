import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { patchOgEdge } from "../og-workerd";

const edge = path.resolve("node_modules/next/dist/compiled/@vercel/og/index.edge.js");

describe("next/og on workerd", () => {
  it("imports its wasm without ?module and fetches no font while the Worker loads", () => {
    const out = patchOgEdge(readFileSync(edge, "utf8"));
    expect(out).toContain('import yoga_wasm from "./yoga.wasm"');
    expect(out).toContain('import resvg_wasm from "./resvg.wasm"');
    expect(out).not.toMatch(/fetch\(\s*new URL\("\.\/Geist-Regular\.ttf"/);
  });
  it("refuses a next/og it does not know", () => {
    expect(() => patchOgEdge("export {}")).toThrow(/re-check the patch/);
  });
});
