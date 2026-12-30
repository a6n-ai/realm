import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// The Worker has D1 only. The one-off copy script under scripts/ is the only reader of Postgres.
const root = join(__dirname, "../..");
// Value imports only; `import type` is erased and cannot load a module.
const PG_IMPORT = /^(?:import|export)\s+(?!type\b)[^;]*?from\s+"(?:postgres|drizzle-orm\/pg-core|drizzle-orm\/postgres-js)"/m;

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name !== "node_modules" && name !== "__tests__") walk(p, out);
    } else if (/\.tsx?$/.test(name) && !name.includes(".test.")) out.push(p);
  }
  return out;
}

describe("the app never loads Postgres", () => {
  it("has no Postgres import in app, lib, src or db", () => {
    const offenders = ["app", "lib", "src", "db"]
      .flatMap((d) => walk(join(root, d)))
      .filter((f) => PG_IMPORT.test(readFileSync(f, "utf8")))
      .map((f) => relative(root, f));
    expect(offenders).toEqual([]);
  });
});
