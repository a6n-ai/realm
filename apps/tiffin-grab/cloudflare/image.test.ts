import { describe, expect, it, vi } from "vitest";
import { cachedCard, cachedImage, resizeImage } from "./image.js";

const ask = (query: string, accept = "image/webp") => new Request(`https://tiffingrab.ca/_next/image?${query}`, { headers: { accept } });
const photo = () => new Response("bytes", { headers: { "content-type": "image/jpeg" } });

function fake(source: () => Response = photo) {
  const seen: { transform?: unknown; output?: unknown } = {};
  const images = {
    input: () => ({
      transform: (t: unknown) => ((seen.transform = t), { output: async (o: unknown) => ((seen.output = o), { response: () => new Response("small", { headers: { "content-type": "image/webp" } }) }) }),
    }),
  };
  const assets = { fetch: vi.fn(async (_r: Request) => source()) };
  const app = vi.fn(async (_r: Request) => source());
  return { seen, assets, app, run: (r: Request) => resizeImage(r, { IMAGES: images, ASSETS: assets }, app) };
}

describe("/_next/image on the TanStack Worker", () => {
  it.each([
    ["an outside address", "url=https%3A%2F%2Fexample.com%2Fa.jpg&w=640&q=75"],
    ["a protocol-relative address", "url=%2F%2Fexample.com%2Flanding%2Fa.jpg&w=640&q=75"],
    ["a source with a query", `url=${encodeURIComponent("/api/files/public/a.jpg?ak=1")}&w=640&q=75`],
    ["a path outside the lists", "url=%2Fapi%2Freceipts%2F1&w=640&q=75"],
    ["a climb out of a listed folder", `url=${encodeURIComponent("/landing/../api/receipts/1")}&w=640&q=75`],
    ["an encoded slash", `url=${encodeURIComponent("/landing/..%2Fapi%2Freceipts%2F1")}&w=640&q=75`],
    ["a width nobody offers", "url=%2Flanding%2Fa.jpg&w=641&q=75"],
    ["another quality", "url=%2Flanding%2Fa.jpg&w=640&q=100"],
    ["no source", "w=640&q=75"],
    ["a climb hidden by a tab", `url=${encodeURIComponent("/landing/.\t./api/receipts/1")}&w=640&q=75`],
    ["a climb hidden by a newline", `url=${encodeURIComponent("/landing/..\n/api/receipts/1")}&w=640&q=75`],
  ])("refuses %s before anything is read", async (_what, query) => {
    const f = fake();
    expect((await f.run(ask(query))).status).toBe(400);
    expect([f.assets.fetch.mock.calls.length, f.app.mock.calls.length]).toEqual([0, 0]);
  });

  it("resizes a static photo from the build's files", async () => {
    const f = fake();
    const res = await f.run(ask("url=%2Flanding%2Fa.jpg&w=640&q=75"));
    expect([res.status, await res.text()]).toEqual([200, "small"]);
    expect([f.seen.transform, f.seen.output]).toEqual([{ width: 640, fit: "scale-down" }, { format: "image/webp", quality: 75 }]);
    expect(new URL(f.assets.fetch.mock.calls[0]![0].url).pathname).toBe("/landing/a.jpg");
  });

  it("asks the app for a stored file as nobody in particular", async () => {
    const f = fake();
    const request = new Request("https://tiffingrab.ca/_next/image?url=%2Fapi%2Ffiles%2Fpublic%2Fa.jpg&w=640&q=75", { headers: { cookie: "session=abc", accept: "*/*" } });
    await f.run(request);
    const asked = f.app.mock.calls[0]![0];
    expect([new URL(asked.url).pathname, asked.headers.get("cookie")]).toEqual(["/api/files/public/a.jpg", null]);
    expect(f.seen.output).toEqual({ format: "image/jpeg", quality: 75 });
  });

  it.each([
    ["a missing file", () => new Response("no", { status: 404 }), 404],
    ["something that is not a picture", () => new Response("<svg/>", { headers: { "content-type": "image/svg+xml" } }), 400],
  ])("passes on %s without resizing", async (_what, source, status) => {
    const f = fake(source);
    expect((await f.run(ask("url=%2Flanding%2Fa.jpg&w=640&q=75"))).status).toBe(status);
    expect(f.seen.transform).toBeUndefined();
  });
});

describe("the image cache", () => {
  const store = () => {
    const kept = new Map<string, Response>();
    return { kept, cache: { match: async (r: Request) => kept.get(r.url)?.clone(), put: async (r: Request, res: Response) => void kept.set(r.url, res) } as unknown as Cache };
  };
  const ctx = () => ({ waitUntil: (p: Promise<unknown>) => void p });
  const good = () => new Response("small", { headers: { "content-type": "image/webp" } });

  it("keys on the picture asked for, not on extra parameters", async () => {
    const { kept, cache } = store();
    const render = vi.fn(async () => good());
    await cachedImage(ask("url=%2Flanding%2Fa.jpg&w=640&q=75"), ctx(), render, cache);
    await cachedImage(ask("junk=1&q=75&w=640&url=%2Flanding%2Fa.jpg"), ctx(), render, cache);
    expect(render).toHaveBeenCalledTimes(1);
    expect(kept.size).toBe(1);
  });

  it("does not keep an answer that sets a cookie", async () => {
    const { kept, cache } = store();
    const res = await cachedImage(ask("url=%2Flanding%2Fa.gif&w=640&q=75"), ctx(), async () => new Response("gif", { headers: { "content-type": "image/gif", "set-cookie": "a=b" } }), cache);
    expect(res.status).toBe(200);
    expect(kept.size).toBe(0);
  });
});

describe("the refer card cache", () => {
  const store = () => {
    const kept = new Map<string, Response>();
    return { kept, cache: { match: async (r: Request) => kept.get(r.url)?.clone(), put: async (r: Request, res: Response) => void kept.set(r.url, res) } as unknown as Cache };
  };
  const ctx = () => ({ waitUntil: (p: Promise<unknown>) => void p });
  const card = (query: string) => new Request(`https://app.tiffingrab.ca/api/refer-card/abcd2345?${query}`);
  const png = () => new Response("png", { headers: { "content-type": "image/png", "cache-control": "public, max-age=3600" } });

  it("does not render again for the same code, size and theme, whatever else is in the query", async () => {
    const { kept, cache } = store();
    const render = vi.fn(async () => png());
    await cachedCard(card("size=og&theme=dark"), ctx(), render, cache);
    const hit = await cachedCard(card("utm=wa&theme=dark&size=og"), ctx(), render, cache);
    expect(render).toHaveBeenCalledTimes(1);
    expect(await hit.text()).toBe("png");
    expect(kept.size).toBe(1);
  });

  it("keeps a copy per size and per theme", async () => {
    const { kept, cache } = store();
    const render = vi.fn(async () => png());
    for (const q of ["", "size=og", "theme=dark", "size=og&theme=dark"]) await cachedCard(card(q), ctx(), render, cache);
    expect(render).toHaveBeenCalledTimes(4);
    expect(kept.size).toBe(4);
  });

  it("treats an unknown size or theme as the default", async () => {
    const { cache } = store();
    const render = vi.fn(async () => png());
    await cachedCard(card(""), ctx(), render, cache);
    await cachedCard(card("size=huge&theme=neon"), ctx(), render, cache);
    expect(render).toHaveBeenCalledTimes(1);
  });

  it("keeps only a 200, so a 404 for a retired code is asked again", async () => {
    const { kept, cache } = store();
    const res = await cachedCard(card(""), ctx(), async () => new Response("Not found", { status: 404 }), cache);
    expect(res.status).toBe(404);
    expect(kept.size).toBe(0);
  });

  it("keeps the route's own one hour lifetime", async () => {
    const { kept, cache } = store();
    const res = await cachedCard(card(""), ctx(), async () => png(), cache);
    expect(res.headers.get("cache-control")).toBe("public, max-age=3600");
    expect([...kept.values()][0].headers.get("cache-control")).toBe("public, max-age=3600");
  });
});
