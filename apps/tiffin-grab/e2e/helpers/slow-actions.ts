import type { Locator, Page } from "@playwright/test";

/** Delay Next.js server actions so loading overlays stay visible in E2E. */
export async function slowServerActions(page: Page, delayMs = 1200) {
  await page.route("**/*", async (route) => {
    const req = route.request();
    if (req.method() === "POST" && req.headers()["next-action"]) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
    await route.continue();
  });
}

/** Delays the data of a client navigation on either app (TanStack server functions, Next RSC payloads), past the skeleton delay. */
export async function slowPageData(page: Page, delayMs = 2_000) {
  await page.route(/\/_serverFn\/|[?&]_rsc=/, async (route) => {
    await new Promise((r) => setTimeout(r, delayMs));
    await route.continue().catch(() => {});
  });
}

/** What the user sees of one element every 250 ms while a navigation is in flight. */
export async function stayedVisible(page: Page, target: Locator, forMs = 3_000) {
  const seen: boolean[] = [];
  for (let i = 0; i < forMs / 250; i++) {
    seen.push(await target.isVisible());
    await page.waitForTimeout(250);
  }
  return seen.every(Boolean);
}
