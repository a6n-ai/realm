import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "../..");

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
  );
}

const rel = (f: string) => f.slice(ROOT.length + 1);

describe("no Next leftovers", () => {
  it("app/ holds no page, layout, loading or error file", () => {
    const left = walk(join(ROOT, "app")).filter((f) => /\/(page|layout|loading|error)\.tsx$/.test(f));
    expect(left.map(rel)).toEqual([]);
  });

  it("no non-client .tsx declares an async server component", () => {
    const left = [...walk(join(ROOT, "app")), ...walk(join(ROOT, "components"))]
      .filter((f) => f.endsWith(".tsx"))
      .filter((f) => {
        const src = readFileSync(f, "utf8");
        return !/^\s*(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*["']use client["']/.test(src) && /async function [A-Z]/.test(src);
      });
    expect(left.map(rel)).toEqual([]);
  });
});
