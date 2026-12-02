/**
 * Visits every route of the Next app that has no hand-written smoke entry and records what a healthy page looks like
 * (status, final path, first h1) into e2e/routes.generated.json. Dynamic routes are found by following links on the pages
 * already visited. Run against a preview with the seeded logins:
 *
 *   BASE=http://localhost:8787 pnpm exec tsx scripts/capture-routes.ts
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { chromium, type BrowserContext } from "@playwright/test";
import { ALL_ADMIN_ROUTES } from "../e2e/admin/routes";
import { CUSTOMER_ROUTES } from "../e2e/customer/routes";
import { PUBLIC_ROUTES } from "../e2e/public/routes";
import { listAppRoutes } from "./list-routes";

const BASE = process.env.BASE ?? "http://localhost:8787";
const registered = new Set([...ALL_ADMIN_ROUTES, ...CUSTOMER_ROUTES, ...PUBLIC_ROUTES].map((r) => r.path.split("?")[0]!));
const areaOf = (route: string) => (route.startsWith("/dashboard") ? "admin" : route.startsWith("/me") ? "customer" : "public");
const toRegex = (route: string) => new RegExp(`^${route.replace(/\[[^\]]+\]/g, "[^/?#]+")}$`);

type Entry = { route: string; path: string; area: string; status: number; finalPath: string; h1: string | null };

const entries: Entry[] = [];
const save = () => writeFileSync("e2e/routes.generated.json", `${JSON.stringify([...entries].sort((a, b) => a.route.localeCompare(b.route)), null, 2)}\n`);

async function main() {
  const browser = await chromium.launch();
  const contexts: Record<string, BrowserContext> = {
    admin: await browser.newContext({ baseURL: BASE, storageState: "e2e/.auth/admin.json" }),
    customer: await browser.newContext({ baseURL: BASE, storageState: "e2e/.auth/customer.json" }),
    public: await browser.newContext({ baseURL: BASE }),
  };
  const all = listAppRoutes("app").filter((r) => !r.route.startsWith("/site/"));
  const seen = new Map<string, Set<string>>(); // area -> hrefs seen
  // Resumable: entries that already captured cleanly are kept, the rest are visited again.
  const previous: Entry[] = existsSync("e2e/routes.generated.json") ? JSON.parse(readFileSync("e2e/routes.generated.json", "utf8")) : [];
  const done = new Map(previous.filter((e) => e.status > 0 && e.status < 400).map((e) => [e.route, e]));
  entries.push(...done.values());

  const visit = async (route: string, path: string) => {
    if (done.has(route)) return;
    const area = areaOf(route);
    const page = await contexts[area]!.newPage();
    try {
      const res = await page.goto(path, { waitUntil: "domcontentloaded", timeout: 60_000 });
      await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
      const h1 = await page.locator("h1").first().innerText({ timeout: 3000 }).catch(() => null);
      const hrefs = await page.$$eval("a[href^='/']", (as) => as.map((a) => (a as HTMLAnchorElement).getAttribute("href")!));
      const set = seen.get(area) ?? new Set();
      for (const h of hrefs) set.add(h.split(/[?#]/)[0]!);
      seen.set(area, set);
      entries.push({ route, path, area, status: res?.status() ?? 0, finalPath: new URL(page.url()).pathname, h1: h1?.trim() ?? null });
    } catch (err) {
      if (/ERR_CONNECTION_(REFUSED|RESET)/.test(String(err))) throw new Error(`the preview stopped answering at ${path}`);
      entries.push({ route, path, area, status: 0, finalPath: path, h1: `ERROR ${(err as Error).message.split("\n")[0]}` });
    } finally {
      await page.close();
    }
  };

  for (const r of all.filter((x) => !x.dynamic && !registered.has(x.route))) await visit(r.route, r.route);
  // /site/<org>/x is the public page /x after the front door's rewrite; the health pages need the health host and are excluded.
  for (const r of listAppRoutes("app").filter((x) => x.route.startsWith("/site/[org]/") && !x.route.includes("/health") && !x.route.replace("/site/[org]", "").includes("["))) {
    await visit(r.route, r.route.replace("/site/[org]", "") || "/");
  }
  // Pages already in the registries still feed the link crawl.
  for (const path of [...registered].filter((p) => !p.includes("["))) {
    const area = areaOf(path);
    const page = await contexts[area]!.newPage();
    await page.goto(path, { waitUntil: "domcontentloaded", timeout: 60_000 }).catch(() => {});
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
    const hrefs = await page.$$eval("a[href^='/']", (as) => as.map((a) => (a as HTMLAnchorElement).getAttribute("href")!)).catch(() => []);
    const set = seen.get(area) ?? new Set();
    for (const h of hrefs) set.add(h.split(/[?#]/)[0]!);
    seen.set(area, set);
    await page.close();
  }
  // A link that is itself a static route (".../import", ".../new") is not an example of the dynamic route.
  const staticRoutes = new Set(all.filter((x) => !x.dynamic).map((x) => x.route));
  for (const r of all.filter((x) => x.dynamic)) {
    const re = toRegex(r.route);
    const hit = [...(seen.get(areaOf(r.route)) ?? [])].find((h) => re.test(h) && !staticRoutes.has(h));
    if (hit) await visit(r.route, hit);
    else console.log(`no link to ${r.route} in the seeded data`);
  }
  await browser.close();
  save();
  console.log(`${entries.length} routes captured; non-2xx: ${entries.filter((e) => e.status >= 400).map((e) => `${e.route} ${e.status}`).join(", ") || "none"}`);
}

main().catch((err) => {
  save();
  console.error(err);
  process.exit(1);
});
