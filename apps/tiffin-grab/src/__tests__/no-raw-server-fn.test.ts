import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === "__tests__" ? [] : files(p);
    return /\.(ts|tsx)$/.test(name) && !name.endsWith(".gen.ts") ? [p] : [];
  });
}

describe("server functions", () => {
  it("are created only through guardedFn or publicFn, so none ships without a permission decision", () => {
    const offenders = files("src")
      .filter((f) => f !== join("src", "lib", "guarded.fns.ts"))
      .filter((f) => /\bcreateServerFn\b/.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });
});
