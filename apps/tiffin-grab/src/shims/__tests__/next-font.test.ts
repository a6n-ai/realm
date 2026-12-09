import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import localFont, { Bricolage_Grotesque, Caveat, Poppins, Space_Mono } from "../next-font";

const css = readFileSync("src/shims/fonts.css", "utf8");

describe("next/font shim", () => {
  it("hands back the class that sets the font's CSS variable", () => {
    expect(Poppins({ variable: "--font-poppins" })).toMatchObject({ className: "tg-font-poppins", variable: "tg-font-poppins" });
    expect(localFont({ variable: "--font-geist-sans" }).variable).toBe("tg-font-geist-sans");
    for (const font of [Caveat, Space_Mono, Bricolage_Grotesque]) expect(font({ variable: "--font-x" }).variable).toBe("tg-font-x");
  });

  it("has a stylesheet rule for every font variable the app declares", () => {
    const files = execFileSync("git", ["ls-files", "app", "components"], { encoding: "utf8" }).split("\n").filter((f) => /\.tsx?$/.test(f));
    const variables = files.flatMap((f) => {
      const src = readFileSync(f, "utf8");
      return /next\/font\//.test(src) ? [...src.matchAll(/variable:\s*"--([\w-]+)"/g)].map((m) => m[1]!) : [];
    });
    expect(variables.length).toBeGreaterThanOrEqual(6);
    for (const v of new Set(variables)) expect(css, v).toMatch(new RegExp(`\\.tg-${v}\\s*\\{[^}]*--${v}:`));
  });
});
