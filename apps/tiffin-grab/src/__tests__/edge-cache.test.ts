import { describe, expect, it, vi } from "vitest";
import { throughEdgeCache } from "../edge-cache";

function fakeCache() {
  const store = new Map<string, Response>();
  return {
    store,
    match: async (k: Request) => store.get(k.url)?.clone(),
    put: async (k: Request, r: Response) => void store.set(k.url, r),
  };
}

/** One visitor after another against one cache; `seen` is the cookie header each render was given. */
function worker(answer: () => Response = () => new Response("<html>", { headers: { "content-type": "text/html; charset=utf-8" } })) {
  const cache = fakeCache();
  const seen: (string | null)[] = [];
  const pending: Promise<unknown>[] = [];
  const visit = async (url: string, headers: Record<string, string> = {}, method = "GET") => {
    const res = await throughEdgeCache(
      new Request(url, { method, headers }),
      {},
      { waitUntil: (p: Promise<unknown>) => void pending.push(p) },
      async (r) => {
        seen.push(r.headers.get("cookie"));
        return answer();
      },
      cache,
    );
    await Promise.all(pending);
    return res;
  };
  return { visit, seen, cache };
}

describe("edge cache in front of the TanStack Worker", () => {
  it.each(["https://tiffingrab.ca/faq", "https://tiffingrab.ca/", "https://health.tiffingrab.ca/pricing"])("renders %s once for everyone", async (url) => {
    const w = worker();
    const first = await w.visit(url);
    const second = await w.visit(url);
    expect(w.seen).toHaveLength(1);
    expect(await second.text()).toBe("<html>");
    for (const res of [first, second]) expect(res.headers.get("cache-control")).toMatch(/^public, max-age=0, must-revalidate/);
  });

  it("gives a preview version no part of the cache the live version serves from", async () => {
    const shared = fakeCache();
    shared.store.set("https://tiffingrab.ca/faq", new Response("the live page"));
    vi.stubGlobal("caches", { default: shared });
    const pending: Promise<unknown>[] = [];
    const ask = (url: string) =>
      throughEdgeCache(new Request(url), { PREVIEW_VERSION: "1" }, { waitUntil: (p: Promise<unknown>) => void pending.push(p) }, async () => new Response("<html>", { headers: { "content-type": "text/html" } }));
    expect(await (await ask("https://tiffingrab.ca/faq")).text()).toBe("<html>");
    await ask("https://tiffingrab.ca/");
    await Promise.all(pending);
    expect([...shared.store.keys()]).toEqual(["https://tiffingrab.ca/faq"]);
    vi.unstubAllGlobals();
  });

  it("keeps the two sites apart", async () => {
    const w = worker();
    await w.visit("https://tiffingrab.ca/faq");
    await w.visit("https://health.tiffingrab.ca/faq");
    expect(w.seen).toHaveLength(2);
  });

  it("renders a copy it will keep without the visitor's cookies", async () => {
    const w = worker();
    await w.visit("https://tiffingrab.ca/faq", { cookie: "__Secure-tiffingrab.session_token=abc; tg_signed_in=1" });
    expect(w.seen).toEqual([null]);
  });

  it.each([
    ["a franchise pick", "https://tiffingrab.ca/faq", { cookie: "franchise=TOR" }],
    ["a referral link", "https://tiffingrab.ca/faq?ref=ABC234", {}],
    ["an agent asking for markdown", "https://tiffingrab.ca/faq", { accept: "text/markdown" }],
    ["a session whose hint is out of step", "https://tiffingrab.ca/faq", { cookie: "tiffingrab.session_token=abc" }],
  ] as [string, string, Record<string, string>][])("renders again for %s, and keeps it private", async (_what, url, headers) => {
    const w = worker();
    const res = await w.visit(url, headers);
    await w.visit(url, headers);
    expect(w.seen).toEqual([headers.cookie ?? null, headers.cookie ?? null]);
    expect(w.cache.store.size).toBe(0);
    expect(res.headers.get("cache-control")).toBe("private, no-cache");
  });

  it("answers a signed-in page with no-store and its cookies read", async () => {
    const w = worker();
    const res = await w.visit("https://app.tiffingrab.ca/me", { cookie: "tiffingrab.session_token=abc" });
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(w.seen).toEqual(["tiffingrab.session_token=abc"]);
    expect(w.cache.store.size).toBe(0);
  });

  it("leaves a handler's own cache header alone", async () => {
    const w = worker(() => new Response("x", { headers: { "cache-control": "public, max-age=31536000, immutable" } }));
    const res = await w.visit("https://tiffingrab.ca/api/files/public/a.jpg");
    expect(res.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
  });

  it("renders a public API answer once for two visitors, one copy per query", async () => {
    const w = worker(() => new Response("{}", { headers: { "content-type": "application/json", "cache-control": "public, max-age=300, s-maxage=300" } }));
    for (const query of ["", "", "?postal=M5V"]) await w.visit(`https://tiffingrab.ca/api/public/v1/plans${query}`);
    expect(w.seen).toHaveLength(2);
  });

  it.each([
    ["a missing page", () => new Response("<html>", { status: 404, headers: { "content-type": "text/html" } })],
    ["an answer that sets a cookie", () => new Response("<html>", { headers: { "content-type": "text/html", "set-cookie": "a=1" } })],
    ["an answer that is not a page", () => new Response("{}", { headers: { "content-type": "application/json" } })],
  ])("does not keep %s", async (_what, answer) => {
    const w = worker(answer);
    await w.visit("https://tiffingrab.ca/faq");
    await w.visit("https://tiffingrab.ca/faq");
    expect(w.seen).toHaveLength(2);
    expect(w.cache.store.size).toBe(0);
  });
});
