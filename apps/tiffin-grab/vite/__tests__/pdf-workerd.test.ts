import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { patchPdfModule } from "../pdf-workerd";

const store = path.resolve("../../node_modules/.pnpm");
function installed(name: string, file: string) {
  const dir = readdirSync(store).find((d) => d.startsWith(`${name}@`))!;
  return path.join(store, dir, "node_modules", name, file);
}
const yogaLoad = installed("yoga-layout", "dist/src/load.js");

describe("@react-pdf on workerd", () => {
  it("gives yoga a precompiled wasm module instead of compiling base64 at run time", () => {
    const wasm = path.resolve("node_modules/.cache/tiffin-yoga.wasm");
    const out = patchPdfModule(yogaLoad, readFileSync(yogaLoad, "utf8"))!;
    expect(out).toContain(`import wasm from ${JSON.stringify(wasm)}`);
    expect(out).toContain("instantiateWasm");
    expect(readFileSync(wasm).subarray(0, 4).toString("latin1")).toBe("\0asm");
  });

  it("removes pdfkit's import.meta.url lookup, which throws while the Worker loads", () => {
    const file = installed("pdfkit", "js/pdfkit.browser.mjs");
    const out = patchPdfModule(file, readFileSync(file, "utf8"))!;
    expect(out).not.toMatch(/new URL\([^)]*import\.meta\.url\)/);
  });

  // Vite takes pdfkit's browser build, which ships no font metrics, beside @react-pdf/font's Node build, which registers none.
  it("registers the 14 standard fonts in pdfkit's browser build", () => {
    const file = installed("pdfkit", "js/pdfkit.browser.mjs");
    const out = patchPdfModule(file, readFileSync(file, "utf8"))!;
    expect(out.match(/from "\.\/standard-fonts\/\w+\.mjs"/g)).toHaveLength(14);
    expect(out).toMatch(/\nregisterStdFonts\(sf0, .*sf13\);/);
  });

  it("fails the build when pdfkit no longer has the line it patches", () => {
    expect(() => patchPdfModule(installed("pdfkit", "js/pdfkit.browser.mjs"), "export {}")).toThrow(/pdfkit changed/);
  });

  it("leaves every other module alone", () => {
    expect(patchPdfModule("/x/node_modules/other/index.js", "export {}")).toBeNull();
  });
});
