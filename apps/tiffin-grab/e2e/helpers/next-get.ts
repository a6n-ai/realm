import type { APIRequestContext } from "@playwright/test";

/** The Next preview now and then answers 500 while it regenerates a page a save marked stale ("This promise was created
 *  by a request that has since ended", Next's response cache on workerd), and answers the next request. Ask again. */
export async function fromNext(ctx: APIRequestContext, url: string) {
  let res = await ctx.get(url);
  for (let i = 0; i < 5 && res.status() >= 500; i++) res = await ctx.get(url);
  return res;
}
