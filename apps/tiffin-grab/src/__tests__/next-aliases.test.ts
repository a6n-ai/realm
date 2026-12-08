import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { nextAliases } from "../../vite/next-aliases";

// An unaliased next/* import pulls Next's own server code into the Worker, where it fails only when that path runs.
describe("next/* imports in shared code", () => {
  const aliases = nextAliases(new URL("../../", import.meta.url));

  it("each has a shim alias", () => {
    const files = execFileSync("git", ["ls-files", "lib", "components", "db"], { encoding: "utf8" }).split("\n").filter((f) => /\.tsx?$/.test(f) && !/__tests__|\.test\./.test(f));
    const missing = new Set<string>();
    for (const f of files) {
      for (const m of readFileSync(f, "utf8").matchAll(/^import (?!type\b)[^;]*?from ["'](next(?:\/[\w/-]+)?)["']/gm)) {
        if (!aliases[m[1]!]) missing.add(`${m[1]} (${f})`);
      }
    }
    expect([...missing]).toEqual([]);
  });

  // better-auth's nextCookies imports "next/headers.js": past the shim, every cookie it set was silently dropped.
  it("gives a dependency's .js spelling the same shim", () => {
    for (const [name, file] of Object.entries(aliases)) if (name.startsWith("next/") && !name.endsWith(".js")) expect(aliases[`${name}.js`], name).toBe(file);
    expect(aliases["next/headers.js"]).toContain("src/shims/next-headers");
    expect(readFileSync("vite.config.mts", "utf8")).toContain("...nextAliases(");
  });
});
