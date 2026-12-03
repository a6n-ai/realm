import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// An unaliased next/* import pulls Next's own server code into the Worker, where it fails only when that path runs.
describe("next/* imports in shared code", () => {
  it("each has a shim alias in vite.config.mts", () => {
    const config = readFileSync("vite.config.mts", "utf8");
    const files = execFileSync("git", ["ls-files", "lib", "components", "db"], { encoding: "utf8" }).split("\n").filter((f) => /\.tsx?$/.test(f) && !/__tests__|\.test\./.test(f));
    const missing = new Set<string>();
    for (const f of files) {
      for (const m of readFileSync(f, "utf8").matchAll(/^import (?!type\b)[^;]*?from ["'](next(?:\/[\w/-]+)?)["']/gm)) {
        if (!config.includes(`"${m[1]}": `)) missing.add(`${m[1]} (${f})`);
      }
    }
    expect([...missing]).toEqual([]);
  });
});
