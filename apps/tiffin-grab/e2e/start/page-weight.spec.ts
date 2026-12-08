import { expect, test, type Browser, type Request } from "@playwright/test";
import { NEXT_URL, START_URL } from "../helpers/parity";

/** The JavaScript a first visit downloads: bytes on the wire, unpacked bytes and file count. */
async function javascript(browser: Browser, url: string) {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  // Counted from the requests themselves: the page's resource timing buffer stops at 250 entries.
  const scripts: Request[] = [];
  page.on("requestfinished", (r) => {
    const at = new URL(r.url());
    if (at.origin === new URL(url).origin && /\.m?js$/.test(at.pathname)) scripts.push(r);
  });
  await page.goto(url, { waitUntil: "networkidle" });
  const found = await Promise.all(scripts.map(async (r) => [(await r.sizes()).responseBodySize, (await (await r.response())!.body()).length] as const));
  await context.close();
  const sum = (i: 0 | 1) => Math.round(found.reduce((total, f) => total + f[i], 0) / 1024);
  return { files: found.length, wire: sum(0), raw: sum(1) };
}

for (const path of ["/", "/pricing"]) {
  test(`${path} ships at most twice the JavaScript of the Next build`, async ({ browser }) => {
    const next = await javascript(browser, `${NEXT_URL}${path}`);
    const start = await javascript(browser, `${START_URL}${path}`);
    console.log(`page weight ${path}: next ${JSON.stringify(next)} start ${JSON.stringify(start)}`);
    expect(next.wire).toBeGreaterThan(50);
    expect(start.wire).toBeLessThanOrEqual(next.wire * 2);
  });
}
