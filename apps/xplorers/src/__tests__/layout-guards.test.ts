import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";

// A Next layout's guard ran before every page below it. A route's loader is a public endpoint, so each server function
// below a route.tsx repeats the guard its Next layout had. The layout file is deleted when its route is ported, so each
// ported guard is listed here: add a line with every dashboard layout that calls requirePermission or requireAdmin.
const LAYOUT_GUARDS = [
  { under: "/dashboard/discounts", call: 'guard({ discount: ["read"] })', was: "app/(dashboard)/dashboard/discounts/layout.tsx" },
  { under: "/dashboard/payments", call: "guardAdmin()", was: "app/(dashboard)/dashboard/payments/layout.tsx" },
  { under: "/dashboard/settings", call: "guardAdmin()", was: "app/(dashboard)/dashboard/settings/layout.tsx" },
  { under: "/dashboard/settings/payments", call: "guardAdmin()", was: "app/(dashboard)/dashboard/settings/payments/layout.tsx" },
  { under: "/dashboard/wallet", call: 'guard({ wallet: ["read"] })', was: "app/(dashboard)/dashboard/wallet/layout.tsx" },
] as const;

const files = (dir: string) => execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", dir], { encoding: "utf8" }).split("\n").filter((f) => f.endsWith(".tsx"));
const path = (file: string) => file.slice("src/routes".length).replace(/\.tsx$/, "").replace(/\/(route|index)$/, "");

function serverFnsOf(route: string, only?: RegExp) {
  const text = readFileSync(route, "utf8");
  const scope = only ? (only.exec(text)?.[0] ?? "") : text;
  return [...text.matchAll(/^import \{([^}]+)\} from "(\.[^"]+\.fns)";/gm)].flatMap(([, names, from]) => {
    const source = readFileSync(`${join(dirname(route), from!)}.ts`, "utf8");
    return names!
      .split(",")
      .map((n) => n.trim())
      .filter((name) => scope.includes(name))
      .map((name) => ({ name, body: source.split(/^(?=export const )/m).find((s) => s.startsWith(`export const ${name} `)) ?? "" }));
  });
}

describe("dashboard layout guards", () => {
  it.each(LAYOUT_GUARDS)("$under: route.tsx calls the guard its Next layout had", ({ under, call }) => {
    const route = `src/routes${under}/route.tsx`;
    expect(existsSync(route), `${route} is missing`).toBe(true);
    const gate = serverFnsOf(route, /beforeLoad[\s\S]*?(?=\n {2}\w+:|\n\}\);)/);
    expect(gate.length, "beforeLoad calls no server function").toBeGreaterThan(0);
    for (const { name, body } of gate) expect(body, `${name} lacks ${call}`).toContain(call);
  });

  it.each(LAYOUT_GUARDS)("$under: every server function of a page below it repeats the guard", ({ under, call }) => {
    const missing: string[] = [];
    let checked = 0;
    for (const route of files("src/routes/dashboard")) {
      const p = path(route);
      if (p !== under && !p.startsWith(`${under}/`)) continue;
      for (const { name, body } of serverFnsOf(route)) {
        checked++;
        if (!body.includes(call)) missing.push(`${p}: ${name} lacks ${call}`);
      }
    }
    expect(checked).toBeGreaterThan(2);
    expect(missing.sort()).toEqual([]);
  });

  it("a layout that still exists in app/ has no route.tsx yet, so a ported layout is deleted and listed above", () => {
    const left = files("app/(dashboard)/dashboard").filter((f) => f.endsWith("/layout.tsx") && f !== "app/(dashboard)/dashboard/layout.tsx");
    const ported = left.filter((f) => existsSync(`src/routes${f.slice("app/(dashboard)".length, -"/layout.tsx".length)}/route.tsx`));
    expect(ported).toEqual([]);
  });
});
