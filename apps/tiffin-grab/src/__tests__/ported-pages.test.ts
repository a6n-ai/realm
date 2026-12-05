import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { describe, expect, it } from "vitest";
import { isPortedPath } from "@/lib/routing/ported";

const RECORD = "src/__tests__/ported-pages.json";

/** Every Next page a TanStack route was copied from, and the layouts around it. */
function copiedFiles() {
  const all = execFileSync("git", ["ls-files", "app/(dashboard)", "app/(customer)", "app/(auth)", "app/(public)", "app/site"], { encoding: "utf8" }).split("\n");
  // A site page's URL has neither the org segment nor health/: the front door and the Host decide those.
  const url = (page: string) => page.replace(/^app\/site\/\[org\](\/health)?/, "").replace(/^app\/\([a-z]+\)/, "").replace(/\/\([^)]+\)/g, "").replace(/\/page\.tsx$/, "").replace(/\[[^\]]+\]/g, "x1") || "/";
  const pages = all.filter((f) => f.endsWith("/page.tsx") && isPortedPath(url(f)));
  const layouts = all.filter((f) => f.endsWith("/layout.tsx") && pages.some((p) => p.startsWith(`${dirname(f)}/`)));
  // Other files whose logic a loader or route repeats.
  const copied = ["app/(dashboard)/dashboard/settings/payments/provider-catalog-loader.tsx", "app/(dashboard)/dashboard/payments/payment-kpis.tsx"];
  return [...pages, ...layouts, ...copied].sort();
}

// The routes are copies: a fix that lands on the Next page would be lost at cutover without this.
describe("ported Next pages", () => {
  it("are unchanged since their TanStack routes were written. If one changed, carry the change to its route, then rerun with UPDATE_PORTED=1", () => {
    const now = Object.fromEntries(copiedFiles().map((f) => [f, createHash("sha256").update(readFileSync(f)).digest("hex").slice(0, 16)]));
    expect(Object.keys(now).length).toBeGreaterThan(20);
    if (process.env.UPDATE_PORTED) writeFileSync(RECORD, `${JSON.stringify(now, null, 2)}\n`);
    expect(now).toEqual(JSON.parse(readFileSync(RECORD, "utf8")));
  });
});
