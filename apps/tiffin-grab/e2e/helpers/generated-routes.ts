import { existsSync, readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { expect } from "@playwright/test";
import { listAppRoutes } from "../../scripts/list-routes";

export type GeneratedRoute = { route: string; path: string; area: "admin" | "customer" | "public"; status: number; finalPath: string; h1: string | null };

/** Routes captured by scripts/capture-routes.ts that answered cleanly, for one area. */
export function generatedFor(area: GeneratedRoute["area"]): GeneratedRoute[] {
  const file = "e2e/routes.generated.json";
  if (!existsSync(file)) return [];
  return (JSON.parse(readFileSync(file, "utf8")) as GeneratedRoute[]).filter((r) => r.area === area && r.status > 0 && r.status < 400);
}

export const headingPattern = (h1: string | null) => (h1 ? new RegExp(h1.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") : undefined);

const staticRoutes = listAppRoutes("app").filter((r) => !r.dynamic).map((r) => r.route);

/**
 * A route with a "[id]" segment has no fixed URL: ids come from the database and change per run. The list page one level
 * above links to real rows, so the first row that is not a static sibling ("/import", "/new") stands in for the route.
 */
export async function resolveDynamicPath(page: Page, route: string): Promise<string> {
  const base = route.slice(0, route.indexOf("["));
  const rest = route.slice(route.indexOf("]") + 1);
  await page.goto(base.replace(/\/$/, ""), { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
  const hrefs = await page.$$eval(`a[href^="${base}"]`, (as) => as.map((a) => a.getAttribute("href")!));
  const siblings = new Set(staticRoutes.filter((r) => r.startsWith(base)).map((r) => r.slice(base.length).split("/")[0]));
  const segment = hrefs.map((h) => h.slice(base.length).split(/[?#/]/)[0]!).find((s) => s && !siblings.has(s));
  expect(segment, `no row on ${base.replace(/\/$/, "")} to stand in for ${route}`).toBeTruthy();
  return `${base}${segment}${rest}`;
}
