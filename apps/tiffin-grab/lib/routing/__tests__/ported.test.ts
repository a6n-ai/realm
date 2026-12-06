import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { isPortedPath } from "../ported";

describe("isPortedPath", () => {
  it("matches a listed page exactly, query and hash aside", () => {
    expect(isPortedPath("/dashboard/settings")).toBe(true);
    expect(isPortedPath("/dashboard/settings?site=healthgrab#x")).toBe(true);
  });

  it("does not claim a child page just because its parent is ported: that link must load from the Next app", () => {
    expect(isPortedPath("/dashboard/settings/google/not-a-page")).toBe(false);
    expect(isPortedPath("/dashboard/settings/promotions/prm_1/more")).toBe(false);
    expect(isPortedPath("/dashboard/settings/general-extra")).toBe(false);
  });

  it("matches one id segment under a /* entry", () => {
    expect(isPortedPath("/dashboard/settings/holidays/hol_1")).toBe(true);
    expect(isPortedPath("/dashboard/settings/scheduled-jobs/complete-plans")).toBe(true);
    expect(isPortedPath("/dashboard/settings/holidays/hol_1/more")).toBe(false);
  });

  it("takes an id in the middle of an entry for one segment only", () => {
    expect(isPortedPath("/dashboard/customers/usr_1/addresses")).toBe(true);
    expect(isPortedPath("/dashboard/customers/usr_1/nosuch")).toBe(false);
    expect(isPortedPath("/dashboard/customers//addresses")).toBe(false);
    expect(isPortedPath("/dashboard/customers/usr_1/more/addresses")).toBe(false);
  });

  it("lists exactly the pages that have a TanStack route", () => {
    const routes = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "src/routes/dashboard", "src/routes/me", "src/routes/_site", "src/routes/_auth", "src/routes/_funnel"], { encoding: "utf8" })
      .split("\n")
      // The splat under _site answers every other address with the not-found page: it is no page's address.
      .filter((f) => f.endsWith(".tsx") && !f.endsWith("route.tsx") && !f.endsWith("/_site/$.tsx"))
      .map((f) => f.replace(/^src\/routes(\/_site|\/_auth|\/_funnel)?/, "").replace(/\.tsx$/, "").replace(/\/index$/, "").replace(/\/\$[A-Za-z]+/g, "/x1") || "/");
    expect(routes.length).toBeGreaterThan(10);
    expect(routes.filter((r) => !isPortedPath(r))).toEqual([]);
  });
});
