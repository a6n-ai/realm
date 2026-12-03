import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { config, proxy } from "./proxy";
import { resolveMode } from "./lib/mode/resolve";

vi.mock("./db/client", () => ({
  db: { select: () => ({ from: async () => [{ id: "org1", clientCode: "main", isDefault: true }] }) },
}));

const get = (url: string) => proxy(new NextRequest(url));

beforeEach(() => vi.stubEnv("BETTER_AUTH_URL", "https://app.tiffingrab.ca"));
afterEach(() => vi.unstubAllEnvs());

describe("apex/www front door", () => {
  it("308s www to the apex keeping path and query", async () => {
    const res = await get("https://www.tiffingrab.ca/menu/weekly?a=1");
    expect(res.status).toBe(308);
    expect(res.headers.get("location")).toBe("https://tiffingrab.ca/menu/weekly?a=1");
  });

  it("308s www even for a non-allowlisted path (www rule runs first)", async () => {
    const res = await get("https://www.tiffingrab.ca/me");
    expect(res.status).toBe(308);
    expect(res.headers.get("location")).toBe("https://tiffingrab.ca/me");
  });

  it.each([
    "/menu/weekly", "/sitemap.xml", "/", "/pricing", "/terms-and-conditions/", "/legal/", "/robots.txt",
    "/api/files/a/b.jpg", "/uploads/x.png", "/landing/figure.json", "/vendor/maplibre-gl-worker-6.15.0.mjs", "/favicon.ico",
    "/logo.svg", "/opengraph-image.png", "/twitter-image.png", "/_next/static/x.js", "/api/auth/get-session",
    "/api/analytics", "/api/public/v1/plans", "/.well-known/api-catalog", "/landing/fonts/poppins-400.woff2", "/landing/stock/hero-mobile.mp4",
  ])("passes %s through to the app on the apex", async (p) => {
    const res = await get(`https://tiffingrab.ca${p}`);
    expect(res.headers.get("location")).toBeNull();
  });

  it.each(["/api/public/v1/plans", "/.well-known/api-catalog"])("serves %s on the apex (not a 404)", async (p) => {
    const res = await get(`https://tiffingrab.ca${p}`);
    expect(res.status).toBe(200);
  });

  it.each([
    ["/me", "https://app.tiffingrab.ca/me"],
    ["/dashboard?x=1", "https://app.tiffingrab.ca/dashboard?x=1"],
    ["/login", "https://app.tiffingrab.ca/login"],
    ["/subscribe?c=WELCOME10", "https://app.tiffingrab.ca/subscribe?c=WELCOME10"],
    ["/api/plans", "https://app.tiffingrab.ca/api/plans"],
    ["/api/other", "https://app.tiffingrab.ca/api/other"],
  ])("308s %s on the apex to app", async (p, to) => {
    const res = await get(`https://tiffingrab.ca${p}`);
    expect(res.status).toBe(308);
    expect(res.headers.get("location")).toBe(to);
  });

  it.each(["/nonexistent-page", "/menus", "/product/thali"])("404s unknown apex path %s with no redirect", async (p) => {
    const res = await get(`https://tiffingrab.ca${p}`);
    expect(res.status).toBe(404);
    expect(res.headers.get("location")).toBeNull();
  });

  it("serves /menu and /pricing.md on the apex", async () => {
    for (const p of ["/menu", "/pricing.md", "/llms.txt"]) expect((await get(`https://tiffingrab.ca${p}`)).status).not.toBe(404);
  });

  it("404s retired WordPress paths instead of bouncing them to app", async () => {
    const res = await get("https://tiffingrab.ca/wp-admin/");
    expect(res.status).toBe(404);
    expect(res.headers.get("location")).toBeNull();
  });

  it("matches apex pages case-insensitively; app routes are case-sensitive", async () => {
    expect((await get("https://tiffingrab.ca/PRICING")).headers.get("location")).toBeNull();
    expect((await get("https://tiffingrab.ca/ME")).status).toBe(404);
  });

  it("404s extension paths that are not allowlisted, serves allowlisted ones", async () => {
    expect((await get("https://tiffingrab.ca/wp-content/uploads/x.jpg")).status).toBe(404);
    expect((await get("https://tiffingrab.ca/manifest.json")).status).toBe(404);
    for (const p of ["/logo.svg", "/robots.txt", "/sitemap.xml", "/_next/static/a.js", "/favicon.ico"]) {
      expect((await get(`https://tiffingrab.ca${p}`)).headers.get("location")).toBeNull();
    }
  });

  it("does not set the referral cookie on front-door redirects", async () => {
    const res = await get("https://www.tiffingrab.ca/menu?ref=ABCDEF");
    expect(res.headers.get("set-cookie")).toBeNull();
    // control: the same code does set the cookie on a normal response
    expect((await get("https://tiffingrab.ca/menu?ref=ABCDEF")).headers.get("set-cookie")).toContain("ABCDEF");
  });

  it("matcher has a host entry so static-looking apex paths reach the proxy", () => {
    const hostEntry = (config.matcher as unknown[]).find((m) => typeof m === "object") as { has: { type: string; key: string; value: string }[] };
    expect(hostEntry.has[0]).toMatchObject({ type: "header", key: "host" });
    const re = new RegExp(`^${hostEntry.has[0].value}$`);
    expect(["tiffingrab.ca", "www.tiffingrab.ca"].every((h) => re.test(h))).toBe(true);
    expect(re.test("app.tiffingrab.ca")).toBe(false);
  });

  it("leaves the app host alone", async () => {
    const res = await get("https://app.tiffingrab.ca/me");
    expect(res.headers.get("location")).toContain("/login");
    expect(res.headers.get("location")).not.toContain("tiffingrab.ca/me");
  });

  it("matcher sends every /site path to the proxy, even with a file extension", () => {
    const first = (config.matcher as unknown[])[0] as string;
    expect(first).toBe("/site/:path*");
    // the generic entry skips extensions, which is why /site needs its own
    const generic = new RegExp(`^${(config.matcher as string[])[1]}$`);
    expect(generic.test("/site/x/foo.png")).toBe(false);
  });

  it("is inert when the app host is not app.<apex> (local dev)", async () => {
    vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
    const res = await get("http://localhost:3000/me");
    expect(res.headers.get("location")).toContain("/login");
  });

  it("keeps the apex /menu on the apex and rewrites it internally; app host /menu is rewritten too", async () => {
    const apex = await get("https://tiffingrab.ca/menu");
    expect(apex.headers.get("location")).toBeNull();
    expect(new URL(apex.headers.get("x-middleware-rewrite")!).host).toBe("tiffingrab.ca");
    expect(new URL(apex.headers.get("x-middleware-rewrite")!).pathname).toBe("/site/org1/menu");
    expect(new URL((await get("https://app.tiffingrab.ca/menu")).headers.get("x-middleware-rewrite")!).pathname).toBe("/site/org1/menu");
  });

  it("serves /refer and a code-shaped /refer/<code> from the site tree on the apex", async () => {
    const page = await get("https://tiffingrab.ca/refer");
    expect(page.headers.get("location")).toBeNull();
    expect(new URL(page.headers.get("x-middleware-rewrite")!).pathname).toBe("/site/org1/refer");
    const friend = await get("https://tiffingrab.ca/refer/k7m2qx");
    expect(friend.headers.get("location")).toBeNull();
    expect(new URL(friend.headers.get("x-middleware-rewrite")!).pathname).toBe("/site/org1/refer/K7M2QX");
  });

  it("sends a mistyped /refer/<x> to the friend page too, which falls back to the general refer content", async () => {
    for (const p of ["/refer/K7M2Q", "/refer/hello"]) {
      const res = await get(`https://tiffingrab.ca${p}`);
      expect(res.headers.get("location")).toBeNull();
      expect(new URL(res.headers.get("x-middleware-rewrite")!).pathname).toMatch(/^\/site\/org1\/refer\/[A-Z0-9]+$/);
    }
  });

  it("keeps /r short links on the apex", async () => {
    expect((await get("https://tiffingrab.ca/r/K7M2QX")).headers.get("location")).toBeNull();
  });

  it("404s external /site on the preview host where the front door is inert", async () => {
    vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
    expect((await get("http://localhost:3000/site/org1/menu")).status).toBe(404);
  });

  it.each([
    "/.env",
    "/.git/config",
    "/Dockerfile",
    "/environment.ts",
    "/next.config.js",
    "/.mcp.json",
    "/src/environments/environment.ts",
    "/wp-login.php",
    // An old WordPress host's cron still wgets this once a minute.
    "/wp-cron.php",
    "/wp-cron.php?doing_wp_cron=1794175340.1",
    "/wp-content/plugins/x.php",
    "/wp-json/wp/v2/users",
  ])("404s scanner probe %s without rewriting", async (p) => {
    const res = await get(`https://tiffingrab.ca${p}`);
    expect(res.status).toBe(404);
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("x-middleware-rewrite")).toBeNull();
  });
});

describe("meal size pages", () => {
  it("serves /pricing/<key> from the site tree on the apex", async () => {
    const res = await get("https://tiffingrab.ca/pricing/item5_regular_veg");
    expect(res.headers.get("location")).toBeNull();
    expect(new URL(res.headers.get("x-middleware-rewrite")!).pathname).toBe("/site/org1/pricing/item5_regular_veg");
  });

  it("308s it from health. to the apex, which sells those sizes", async () => {
    const res = await get("https://health.tiffingrab.ca/pricing/item5_regular_veg");
    expect(res.status).toBe(308);
    expect(res.headers.get("location")).toBe("https://tiffingrab.ca/pricing/item5_regular_veg");
  });
});

describe("health. front door", () => {
  const H = "https://health.tiffingrab.ca";

  it.each(["/", "/menu", "/pricing", "/faq"])("rewrites %s into the health tree", async (p) => {
    const res = await get(`${H}${p}`);
    expect(res.status).not.toBe(404);
    expect(res.headers.get("x-middleware-rewrite")).toBe(`${H}/site/org1/health${p === "/" ? "" : p}`);
  });

  it.each(["/_next/static/x.js", "/logo.svg", "/api/analytics", "/api/auth/get-session", "/uploads/x.png", "/robots.txt", "/sitemap.xml", "/favicon.ico"])(
    "does not redirect %s",
    async (p) => {
      const res = await get(`${H}${p}`);
      expect(res.headers.get("location")).toBeNull();
      expect(res.status).not.toBe(404);
    },
  );

  it.each([
    ["/subscribe", "https://app.tiffingrab.ca/subscribe?mode=healthy"],
    ["/login?x=1", "https://app.tiffingrab.ca/login?x=1&mode=healthy"],
    ["/me", "https://app.tiffingrab.ca/me?mode=healthy"],
  ])("308s app path %s to app. with ?mode=healthy", async (p, to) => {
    const res = await get(`${H}${p}`);
    expect(res.status).toBe(308);
    expect(res.headers.get("location")).toBe(to);
  });

  it("404s an unknown path", async () => {
    const res = await get(`${H}/nonexistent`);
    expect(res.status).toBe(404);
    expect(res.headers.get("location")).toBeNull();
  });

  it.each(["/about", "/contact", "/locations", "/reviews", "/terms", "/privacy"])("308s the shared-shell page %s to the apex", async (p) => {
    const res = await get(`${H}${p}?a=1`);
    expect(res.status).toBe(308);
    expect(res.headers.get("location")).toBe(`https://tiffingrab.ca${p}?a=1`);
  });

  it("builds the apex redirect from config, not the request Host header", async () => {
    const res = await proxy(new NextRequest(`${H}/about`, { headers: { host: "HEALTH.tiffingrab.ca:443" } }));
    expect(res.headers.get("location")).toBe("https://tiffingrab.ca/about");
  });

  it("matches health. from the Host header even when nextUrl says localhost (next dev)", async () => {
    const res = await proxy(new NextRequest("http://localhost:3000/", { headers: { host: "health.localhost:3000" } }));
    expect(res.headers.get("x-middleware-rewrite")).toMatch(/\/site\/[^/]+\/health$/);
  });

  it("matcher host entry covers health.", () => {
    const hostEntry = (config.matcher as unknown[]).find((m) => typeof m === "object") as { has: { value: string }[] };
    expect(new RegExp(`^${hostEntry.has[0].value}$`).test("health.tiffingrab.ca")).toBe(true);
  });

  it("the apex still rewrites to the Indian tree", async () => {
    expect((await get("https://tiffingrab.ca/menu")).headers.get("x-middleware-rewrite")).toBe("https://tiffingrab.ca/site/org1/menu");
  });
});

describe("?mode= cookie", () => {
  it("sets tg_mode from a valid ?mode= and ignores others", async () => {
    const res = await get("https://app.tiffingrab.ca/subscribe?mode=healthy");
    expect(res.headers.get("set-cookie")).toMatch(/tg_mode=healthy.*Domain=tiffingrab\.ca/i);
    expect((await get("https://app.tiffingrab.ca/subscribe?mode=jain")).headers.get("set-cookie")).toBeNull();
  });

  it("forwards tg_mode on the request so the first render resolves it", async () => {
    const res = await get("https://app.tiffingrab.ca/subscribe?mode=healthy");
    expect(res.headers.get("x-middleware-request-cookie")).toMatch(/tg_mode=healthy/);
    expect((await get("https://app.tiffingrab.ca/subscribe?mode=jain")).headers.get("x-middleware-request-cookie")).toBeNull();
  });
});

describe("CUJ 1: arrive from health., subscribe, check out, open /me", () => {
  it("every step resolves to Health, on the first request already", async () => {
    const hop = await get("https://health.tiffingrab.ca/subscribe");
    const landing = new URL(hop.headers.get("location")!);
    expect(landing.host).toBe("app.tiffingrab.ca");

    // The first request on app. has no cookie yet; the layout sees what the proxy forwarded.
    const first = await get(landing.href);
    const sent = first.headers.get("x-middleware-request-cookie") ?? "";
    expect(first.headers.get("x-middleware-request-x-route")).toBe("/subscribe");
    const jar = { get: (n: string) => (sent.startsWith(`${n}=`) ? { value: sent.slice(n.length + 1) } : undefined) };

    expect(resolveMode(landing.hostname, jar, null, "/subscribe")).toBe("healthy");
    expect(resolveMode(landing.hostname, jar, null, "/checkout")).toBe("healthy");
    expect(resolveMode(landing.hostname, jar, ["healthy"], "/me")).toBe("healthy");
  });
});
