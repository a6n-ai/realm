import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import localFont, { Bricolage_Grotesque, DM_Sans } from "../font";

const css = readFileSync("src/shims/fonts.css", "utf8");

describe("next/font shim", () => {
  it("hands back the class that sets the font's CSS variable", () => {
    expect(DM_Sans({ variable: "--font-xl-body" })).toMatchObject({ className: "xp-font-xl-body", variable: "xp-font-xl-body" });
    expect(localFont({ variable: "--font-geist-sans" }).variable).toBe("xp-font-geist-sans");
    expect(Bricolage_Grotesque({ variable: "--font-x" }).variable).toBe("xp-font-x");
  });

  it("has a stylesheet rule for every font variable the app declares", () => {
    const files = execFileSync("git", ["ls-files", "app", "components", "src"], { encoding: "utf8" }).split("\n").filter((f) => /\.tsx?$/.test(f));
    const variables = files.flatMap((f) => {
      const src = readFileSync(f, "utf8");
      return /next\/font/.test(src) ? [...src.matchAll(/variable:\s*"--([\w-]+)"/g)].map((m) => m[1]!) : [];
    });
    expect(variables.length).toBeGreaterThanOrEqual(4);
    // geist/font/* declares these two inside the package, through next/font/local.
    for (const v of new Set([...variables, "font-geist-sans", "font-geist-mono"])) expect(css, v).toMatch(new RegExp(`\\.xp-${v}\\s*\\{[^}]*--${v}:`));
  });
});
