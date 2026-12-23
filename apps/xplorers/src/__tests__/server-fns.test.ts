import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === "__tests__" || name === "node_modules" ? [] : files(p);
    return /\.tsx?$/.test(name) && !name.endsWith(".gen.ts") ? [p] : [];
  });

// "@/" covers the whole app, so a server function in lib/ or components/ is just as reachable.
const ROOTS = ["src", "lib", "components", "app"];
const sources = ROOTS.flatMap((root) => files(root)).map((path) => ({ path, text: readFileSync(path, "utf8") }));
const withServerFns = sources.filter((f) => /\bcreateServerFn\b/.test(f.text));
// The handler's first statement must be the permission decision (or a layout's staff or customer session gate).
const FIRST_STATEMENT = /^\s*\.handler\(\s*async\s*\(\s*(?:\{[^}]*\})?\s*\)\s*=>\s*\{\s*(?:await guard\(|await guardAdmin\(\)|publicAccess\(|(?:const \{[^}]*\} = )?await (?:staffSession|customerSession)\(\))/;

describe("server functions", () => {
  it("live only in *.fns.ts files", () => {
    expect(withServerFns.map((f) => f.path).filter((p) => !p.endsWith(".fns.ts"))).toEqual([]);
  });

  it.each(withServerFns.map((f) => [f.path, f.text] as const))("%s: every handler starts with guard(...), guardAdmin(), staffSession() or publicAccess(...)", (_path, text) => {
    const handlers = [...text.matchAll(/\.handler\(/g)];
    const creations = [...text.matchAll(/\bcreateServerFn\(/g)];
    expect(handlers.length).toBe(creations.length);
    for (const m of handlers) expect(text.slice(m.index!)).toMatch(FIRST_STATEMENT);
  });
});
