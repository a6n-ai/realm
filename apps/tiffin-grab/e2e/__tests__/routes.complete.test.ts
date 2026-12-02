import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { listAppRoutes } from "../../scripts/list-routes";
import { ALL_ADMIN_ROUTES } from "../admin/routes";
import { CUSTOMER_ROUTES } from "../customer/routes";
import { PUBLIC_ROUTES } from "../public/routes";
import { ROUTE_EXCLUSIONS } from "../route-exclusions";

const generated = (existsSync("e2e/routes.generated.json") ? (JSON.parse(readFileSync("e2e/routes.generated.json", "utf8")) as { route: string; status: number }[]) : []).filter((g) => g.status > 0 && g.status < 400);

describe("route coverage", () => {
  it("lists a page.tsx route per page, route groups removed and dynamic segments kept", () => {
    const routes = listAppRoutes("app").map((r) => r.route);
    expect(routes).toContain("/dashboard/orders/[id]");
    expect(routes).toContain("/login");
    expect(routes.some((r) => r.includes("("))).toBe(false);
    expect(listAppRoutes("app").find((r) => r.route === "/dashboard/orders/[id]")?.dynamic).toBe(true);
  });

  it("has a smoke check or a written reason for every route of the app", () => {
    const covered = new Set<string>([...ALL_ADMIN_ROUTES, ...CUSTOMER_ROUTES, ...PUBLIC_ROUTES].map((r) => r.path.split("?")[0]!));
    for (const g of generated) covered.add(g.route);
    // /site/<org>/x is the public page /x after the front door's rewrite.
    const isCovered = (route: string) => covered.has(route) || route in ROUTE_EXCLUSIONS || (route.startsWith("/site/[org]") && covered.has(route.replace("/site/[org]", "") || "/"));
    const missing = listAppRoutes("app").map((r) => r.route).filter((r) => !isCovered(r));
    expect(missing).toEqual([]);
  });

  it("keeps no exclusion or captured route for a page that no longer exists", () => {
    const routes = new Set(listAppRoutes("app").map((r) => r.route));
    expect(Object.keys(ROUTE_EXCLUSIONS).filter((r) => !routes.has(r))).toEqual([]);
    expect(generated.map((g) => g.route).filter((r) => !routes.has(r))).toEqual([]);
  });

  it("gives every exclusion a reason", () => {
    for (const [route, reason] of Object.entries(ROUTE_EXCLUSIONS)) expect(reason.trim(), route).not.toBe("");
  });
});
