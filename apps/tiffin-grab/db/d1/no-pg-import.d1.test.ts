import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "../..");
const PG = new Set(["db/client.ts", "lib/settings/index.ts"]);
// Value imports and re-exports only; `import type` is erased and cannot load a module.
const IMPORT = /^(?:import|export)\s+(?!type\b)[^;]*?from\s+"([^"]+)"|^import\s+"([^"]+)"/gm;

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name === "node_modules" || name === "__tests__" || name === "etl" || name === "spike") continue;
      walk(p, out);
    } else if (/\.ts$/.test(name) && !name.includes(".test.")) out.push(p);
  }
  return out;
}
function resolve(spec: string, from: string): string | null {
  const base = spec.startsWith("@/") ? join(root, spec.slice(2)) : spec.startsWith(".") ? normalize(join(dirname(from), spec)) : null;
  if (!base) return null;
  return [`${base}.ts`, `${base}.tsx`, join(base, "index.ts"), base].find((c) => existsSync(c) && statSync(c).isFile()) ?? null;
}
const edges = new Map<string, string[]>();
const deps = (f: string) => {
  let d = edges.get(f);
  if (!d) {
    d = [...readFileSync(f, "utf8").matchAll(IMPORT)].flatMap((m) => resolve(m[1] ?? m[2]!, f) ?? []);
    edges.set(f, d);
  }
  return d;
};

describe("the D1 side never loads the Postgres client", () => {
  it("reaches neither db/client nor lib/settings from any *.d1 file, db/d1 file or lib/wire facade", () => {
    const entries = [...walk(join(root, "lib")).filter((f) => f.includes(".d1.") || f.includes("/lib/wire/")), ...walk(join(root, "db/d1"))];
    const offenders: string[] = [];
    for (const e of entries) {
      const seen = new Map<string, string | null>([[e, null]]);
      const stack = [e];
      let hit: string | null = null;
      while (stack.length && !hit) {
        const f = stack.pop()!;
        for (const d of deps(f)) {
          if (seen.has(d)) continue;
          seen.set(d, f);
          if (PG.has(relative(root, d))) { hit = d; break; }
          stack.push(d);
        }
      }
      if (hit) {
        const chain: string[] = [];
        for (let x: string | null | undefined = hit; x; x = seen.get(x)) chain.push(relative(root, x));
        offenders.push(chain.reverse().join(" -> "));
      }
    }
    expect(offenders).toEqual([]);
  });
});
