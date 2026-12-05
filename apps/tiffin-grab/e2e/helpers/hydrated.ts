import type { Page } from "@playwright/test";

export function failures(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && /hydrat|did not match/i.test(m.text())) errors.push(m.text()); });
  return errors;
}

// The open realtime stream keeps /me from ever going network-idle; the shell asking for it means the page has hydrated.
export async function openHydrated(page: Page, url: string) {
  const hydrated = page.waitForRequest(/\/api\/realtime\?/);
  await page.goto(url);
  await hydrated;
}
