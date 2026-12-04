import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runFrontDoor } from "../front-door-web";

const orgs = async () => ({ byCode: new Map([["acme", "org_1"]]), defaultId: "org_default" as string | null });
const SESSION = "tiffingrab.session_token=x";

function setup(init: ResponseInit & { body?: string } = {}) {
  const handler = vi.fn(async (req: Request) => {
    const seen = { path: new URL(req.url).pathname, org: req.headers.get("x-realm-org-id"), route: req.headers.get("x-route"), cookie: req.headers.get("cookie") };
    return new Response(JSON.stringify(seen), { status: init.status ?? 200, headers: init.headers });
  });
  const run = (url: string, headers: Record<string, string> = {}) => runFrontDoor(new Request(url, { headers }), { orgs, handler });
  return { handler, run };
}

beforeEach(() => vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000"));
afterEach(() => vi.unstubAllEnvs());

describe("runFrontDoor", () => {
  it("passes the request on with the decided headers and adds the decision's response headers", async () => {
    const { handler, run } = setup();
    const res = await run("http://localhost:3000/me", { cookie: SESSION, "x-route": "/forged" });
    expect(handler).toHaveBeenCalledOnce();
    expect(await res.json()).toMatchObject({ path: "/me", route: "/me", org: null });
    expect(res.headers.get("cache-control")).toBe("no-store, must-revalidate");
  });

  it("hands a rewrite to the handler at the rewritten path and keeps a forced status", async () => {
    const { handler, run } = setup();
    // A site page keeps its visitor path here: TanStack's routes are the public URLs. The org still arrives.
    expect(await (await run("http://localhost:3000/pricing")).json()).toMatchObject({ path: "/pricing", org: "org_default", route: "/pricing" });
    vi.stubEnv("BETTER_AUTH_URL", "https://app.tiffingrab.ca");
    const res = await run("https://tiffingrab.ca/no-such-page");
    expect(res.status).toBe(404);
    expect(handler).toHaveBeenLastCalledWith(expect.objectContaining({ url: expect.stringContaining("/__apex-not-found") }));
  });

  it.each([
    ["the apex", "https://tiffingrab.ca/faq", "/faq"],
    ["health.", "https://health.tiffingrab.ca/faq", "/faq"],
    ["health.'s home", "https://health.tiffingrab.ca/", "/"],
    ["a friend link", "https://tiffingrab.ca/refer/ABC123", "/refer/ABC123"],
  ])("hands a site page on %s to the app at the visitor's path", async (_name, url, path) => {
    vi.stubEnv("BETTER_AUTH_URL", "https://app.tiffingrab.ca");
    const { run } = setup();
    expect(await (await run(url, { cookie: "franchise=acme" })).json()).toMatchObject({ path, org: "org_1" });
  });

  // A public page navigating on the client asks for its data at /_serverFn on the host it is on.
  it.each(["https://tiffingrab.ca", "https://health.tiffingrab.ca", "https://app.tiffingrab.ca"])("serves server function calls on %s", async (host) => {
    vi.stubEnv("BETTER_AUTH_URL", "https://app.tiffingrab.ca");
    const { run } = setup();
    const res = await run(`${host}/_serverFn/abc123`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ path: "/_serverFn/abc123", org: "org_default" });
  });

  it("keeps the visitor's query string on a rewrite", async () => {
    const { handler, run } = setup();
    await run("http://localhost:3000/pricing?utm_source=ad&week=2026-12-07");
    expect(new URL(handler.mock.calls[0]![0].url).search).toBe("?utm_source=ad&week=2026-12-07");
  });

  it("answers a redirect or a direct response without calling the handler", async () => {
    const { handler, run } = setup();
    const redirected = await run("http://localhost:3000/dashboard");
    expect(redirected.status).toBe(307);
    expect(redirected.headers.get("location")).toBe("http://localhost:3000/login?callbackUrl=%2Fdashboard");
    expect((await run("http://localhost:3000/.env")).status).toBe(404);
    expect(handler).not.toHaveBeenCalled();
  });

  it("survives a malformed cookie value and keeps the first of a duplicated name", async () => {
    const { run } = setup();
    const bad = await run("http://localhost:3000/me", { cookie: `${SESSION}; franchise=%E0%A4%A` });
    expect(bad.status).toBe(200);
    const dup = await run("http://localhost:3000/acme/menu", { cookie: "franchise=acme; franchise=other" });
    expect(await dup.json()).toMatchObject({ org: "org_1" });
  });

  it("sets cookies on a redirect and keeps the handler's own cookies on a page", async () => {
    const { run } = setup({ headers: { "set-cookie": "a=b; Path=/" } });
    const redirected = await run("http://localhost:3000/dashboard?ref=ABCD23");
    expect(redirected.headers.getSetCookie().join("\n")).toMatch(/tg_ref=ABCD23; Path=\/;.*Max-Age=\d+;.*SameSite=Lax/);
    const page = await run("http://localhost:3000/me?mode=healthy", { cookie: SESSION });
    const cookies = page.headers.getSetCookie().join("\n");
    expect(cookies).toContain("a=b");
    expect(cookies).toContain("tg_mode=healthy");
  });
});
