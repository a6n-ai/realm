import { expect, type APIRequestContext, type PlaywrightWorkerArgs } from "@playwright/test";
import { expectServedByStart } from "./served-by";

export const NEXT_URL = "http://localhost:8787";
export const START_URL = "http://localhost:8788";

// prerendered: Next froze the public origin into this answer at build time.
export type Ask = { path: string; method?: string; headers?: Record<string, string>; data?: string; prerendered?: boolean };

/** What a client can tell about an answer. Each preview names itself in links, so the two origins read alike. */
async function answer(ctx: APIRequestContext, baseURL: string, ask: Ask) {
  const res = await ctx.fetch(ask.path, { method: ask.method ?? "GET", headers: ask.headers, data: ask.data, maxRedirects: 0 });
  if (baseURL === START_URL) expectServedByStart(res as never);
  const origins = ask.prerendered ? /https?:\/\/(tiffingrab\.ca|localhost:878[78])/g : /(?<=localhost(?::|%3A))878[78]/g;
  const same = (value: string | undefined) => value?.replace(origins, ask.prerendered ? "ORIGIN" : "PORT");
  const headers = res.headers();
  // Next varies every handler on its own router headers, and sends no cache rule where TanStack marks the answer private.
  const vary = headers.vary?.split(",").map((v) => v.trim()).filter((v) => !/^(rsc|next-)/i.test(v)).join(", ");
  return {
    status: res.status(),
    "content-type": headers["content-type"]?.toLowerCase().replace(/\s/g, ""),
    "cache-control": headers["cache-control"] === "private, no-store" ? undefined : headers["cache-control"],
    vary: vary || undefined,
    allow: headers.allow,
    "access-control-allow-origin": headers["access-control-allow-origin"],
    location: same(headers.location),
    link: same(headers.link),
    body: same(await res.text())!,
  };
}

/** Both builds asked the same thing by someone with no session. Returns Next's answer. */
export async function expectSameAnswer(playwright: PlaywrightWorkerArgs["playwright"], ask: Ask) {
  const answers = [];
  for (const baseURL of [NEXT_URL, START_URL]) {
    const ctx = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
    answers.push(await answer(ctx, baseURL, ask));
    await ctx.dispose();
  }
  expect(answers[1], `${ask.method ?? "GET"} ${ask.path}`).toEqual(answers[0]);
  return answers[0]!;
}
