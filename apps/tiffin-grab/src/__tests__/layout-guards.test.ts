import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { describe, expect, it } from "vitest";

const git = (dir: string) => execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", dir], { encoding: "utf8" }).split("\n").filter((f) => f.endsWith(".tsx"));
const url = (file: string, root: string) => file.slice(root.length).replace(/\/\([^)]+\)/g, "").replace(/\/(page|layout|route|index)\.tsx$/, "").replace(/\.tsx$/, "");

/** What each Next layout under the dashboard requires of every page below it. */
const layouts = git("app/(dashboard)/dashboard")
  .filter((f) => f.endsWith("/layout.tsx") && f !== "app/(dashboard)/dashboard/layout.tsx")
  .flatMap((f) => [...readFileSync(f, "utf8").matchAll(/requirePagePermission\((\{[^)]*\})\)/g)].map((m) => ({ under: url(f, "app/(dashboard)"), permission: m[1]! })));

/** The server functions a route imports, with each one's source. */
function loadersOf(route: string) {
  return [...readFileSync(route, "utf8").matchAll(/^import \{([^}]+)\} from "(\.[^"]+\.fns)";/gm)].flatMap(([, names, from]) => {
    const source = readFileSync(`${join(dirname(route), from!)}.ts`, "utf8");
    return names!.split(",").map((n) => n.trim()).map((name) => ({ name, body: source.split(/^(?=export const )/m).find((s) => s.startsWith(`export const ${name} `)) ?? "" }));
  });
}

// Next runs a layout's check for every page below it. A server function is called on its own, so it repeats them.
describe("Next layout guards", () => {
  it("are repeated by every server function of a route below that layout", () => {
    expect(layouts.length).toBeGreaterThan(3);
    const missing: string[] = [];
    let checked = 0;
    for (const route of git("src/routes/dashboard")) {
      const path = url(route, "src/routes");
      for (const { permission } of layouts.filter((l) => path === l.under || path.startsWith(`${l.under}/`))) {
        for (const { name, body } of loadersOf(route)) {
          checked++;
          if (!body.includes(`guard(${permission})`)) missing.push(`${path}: ${name} lacks ${permission}`);
        }
      }
    }
    expect(checked).toBeGreaterThan(30);
    expect(missing.sort()).toEqual([]);
  });
});
