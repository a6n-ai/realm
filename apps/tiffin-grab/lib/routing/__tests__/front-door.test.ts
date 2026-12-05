import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HEALTH_PAGES, apexOnlyPage } from "../apex";
import { frontDoor, type FrontDoorDecision } from "../front-door";
import publicPages from "../public-pages.json";

const ORGS = { byCode: new Map([["acme", "org_1"]]), defaultId: "org_default" as string | null };
const SESSION = "tiffingrab.session_token";

async function run(
  url: string,
  o: { method?: string; headers?: Record<string, string>; cookies?: Record<string, string>; defaultId?: string | null } = {},
): Promise<FrontDoorDecision> {
  const jar = new Map(Object.entries(o.cookies ?? {}));
  return frontDoor({
    method: o.method ?? "GET",
    url: new URL(url),
    headers: new Headers(o.headers),
    cookies: { get: (n) => jar.get(n), has: (n) => jar.has(n) },
    orgs: async () => ({ ...ORGS, defaultId: o.defaultId === undefined ? ORGS.defaultId : o.defaultId }),
  });
}
const header = (d: FrontDoorDecision, name: string) => ("requestHeaders" in d ? d.requestHeaders.get(name) : undefined);

beforeEach(() => vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000"));
afterEach(() => vi.unstubAllEnvs());

describe("front door: probes", () => {
  it("404s a scanner path before anything else", async () => {
    expect(await run("http://localhost:3000/.env")).toMatchObject({ kind: "respond", status: 404, body: null });
  });
});

describe("front door: hosts", () => {
  beforeEach(() => vi.stubEnv("BETTER_AUTH_URL", "https://app.tiffingrab.ca"));

  it("sends www to the apex with path and query", async () => {
    expect(await run("https://www.tiffingrab.ca/menu?a=1")).toMatchObject({ kind: "redirect", status: 308, location: "https://tiffingrab.ca/menu?a=1" });
  });
  it("sends an app-only path on the apex to the app host", async () => {
    expect(await run("https://tiffingrab.ca/subscribe?x=1")).toMatchObject({ kind: "redirect", status: 308, location: "https://app.tiffingrab.ca/subscribe?x=1" });
  });
  it("rewrites an unknown apex path to the not-found page with a 404", async () => {
    expect(await run("https://tiffingrab.ca/no-such-page")).toMatchObject({ kind: "rewrite", to: "/__apex-not-found", status: 404 });
  });
  it("sends an app path on the health host to the app with mode=healthy, and an apex-only page to the apex", async () => {
    expect(await run("https://health.tiffingrab.ca/subscribe")).toMatchObject({ kind: "redirect", status: 308, location: "https://app.tiffingrab.ca/subscribe?mode=healthy" });
    const apexOnly = publicPages.find((p) => apexOnlyPage(p))!;
    expect(await run(`https://health.tiffingrab.ca${apexOnly}`)).toMatchObject({ kind: "redirect", status: 308, location: `https://tiffingrab.ca${apexOnly}` });
  });
  it("rewrites a health page into the health site tree", async () => {
    const page = [...HEALTH_PAGES].find((p) => p !== "/")!;
    expect(await run(`https://health.tiffingrab.ca${page}`)).toMatchObject({ kind: "rewrite", to: `/site/org_default/health${page}` });
  });
  it("is inert when the app URL has no app. host", async () => {
    vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
    expect((await run("http://www.localhost:3000/subscribe")).kind).toBe("next");
  });
});

describe("front door: franchise resolution", () => {
  it("resolves the URL segment, then the franchise cookie, then the default", async () => {
    expect(header(await run("http://localhost:3000/acme/menu"), "x-realm-org-id")).toBe("org_1");
    expect(header(await run("http://localhost:3000/nosuch/menu", { cookies: { franchise: "acme" } }), "x-realm-org-id")).toBe("org_1");
    expect(header(await run("http://localhost:3000/nosuch/menu"), "x-realm-org-id")).toBe("org_default");
  });
  it("redirects to /locations when nothing resolves", async () => {
    expect(await run("http://localhost:3000/nosuch/menu", { defaultId: null })).toMatchObject({ kind: "redirect", location: "http://localhost:3000/locations" });
  });
  it("resolves no franchise on dashboard, me and api paths", async () => {
    expect(header(await run("http://localhost:3000/me", { cookies: { [SESSION]: "x" } }), "x-realm-org-id")).toBeNull();
    expect(header(await run("http://localhost:3000/api/public/x"), "x-realm-org-id")).toBeNull();
  });
  it("never forwards a client-sent x-realm-org-id or x-route", async () => {
    const forged = { "x-realm-org-id": "forged", "x-route": "/forged" };
    const page = await run("http://localhost:3000/acme/menu", { headers: forged });
    expect(header(page, "x-realm-org-id")).toBe("org_1");
    expect(header(page, "x-route")).toBe("/acme/menu");
    expect(header(await run("http://localhost:3000/me", { headers: forged, cookies: { [SESSION]: "x" } }), "x-realm-org-id")).toBeNull();
    const md = await run("http://localhost:3000/pricing", { headers: { ...forged, accept: "text/markdown" } });
    expect(header(md, "x-realm-org-id")).not.toBe("forged");
  });
});

describe("front door: site tree", () => {
  it("rewrites public pages into /site/<org>", async () => {
    expect(await run("http://localhost:3000/pricing")).toMatchObject({ kind: "rewrite", to: "/site/org_default/pricing" });
    expect(await run("http://localhost:3000/")).toMatchObject({ kind: "rewrite", to: "/site/org_default" });
    expect(await run("http://localhost:3000/pricing", { defaultId: "org_x" })).toMatchObject({ to: "/site/org_x/pricing" });
  });
  it("normalises a referral friend path", async () => {
    expect(await run("http://localhost:3000/refer/ab-12")).toMatchObject({ kind: "rewrite", to: "/site/org_default/refer/AB12" });
  });
  it("404s a direct hit on /site", async () => {
    expect(await run("http://localhost:3000/site/x")).toMatchObject({ kind: "respond", status: 404 });
  });
  it("keeps indexed area URLs alive as anchors on /locations", async () => {
    expect(await run("http://localhost:3000/locations/north-york")).toMatchObject({ kind: "redirect", status: 308, location: "http://localhost:3000/locations#north-york" });
  });
  it("serves markdown to an agent that asks for it", async () => {
    expect(await run("http://localhost:3000/pricing", { headers: { accept: "text/markdown" } })).toMatchObject({ kind: "rewrite", to: "/agents-md" });
  });
});

describe("front door: api", () => {
  beforeEach(() => vi.stubEnv("CORS_ORIGINS", "https://partner.example"));

  it("lets /api/public through ungated", async () => {
    expect((await run("http://localhost:3000/api/public/v1/x")).kind).toBe("next");
  });
  it("answers a preflight from an allowed origin before the session gate", async () => {
    const d = await run("http://localhost:3000/api/x", { method: "OPTIONS", headers: { origin: "https://partner.example" } });
    expect(d).toMatchObject({ kind: "respond", status: 204, headers: { "Access-Control-Allow-Origin": "https://partner.example" } });
  });
  it("401s a non-public api path without a session, with a problem body and CORS", async () => {
    const d = await run("http://localhost:3000/api/customers", { headers: { origin: "https://partner.example" } });
    expect(d).toMatchObject({ kind: "respond", status: 401, headers: { "content-type": "application/problem+json", "Access-Control-Allow-Origin": "https://partner.example" } });
    expect(JSON.parse((d as { body: string }).body)).toMatchObject({ status: 401, title: "Unauthorized" });
  });
  it("passes a public api path and a session-bearing request", async () => {
    expect((await run("http://localhost:3000/api/health")).kind).toBe("next");
    expect((await run("http://localhost:3000/api/customers", { cookies: { [SESSION]: "x" } })).kind).toBe("next");
  });
});

describe("front door: guarded pages", () => {
  it("sends a visitor without a session to login, keeping the query", async () => {
    expect(await run("http://localhost:3000/dashboard/orders?month=2026-12")).toMatchObject({
      kind: "redirect",
      location: "http://localhost:3000/login?callbackUrl=%2Fdashboard%2Forders%3Fmonth%3D2026-12",
    });
  });
  it("lets a session through with no-store", async () => {
    for (const path of ["/dashboard/orders", "/me", "/activate/x"]) {
      expect(await run(`http://localhost:3000${path}`, { cookies: { [SESSION]: "x" } })).toMatchObject({ kind: "next", headers: { "Cache-Control": "no-store, must-revalidate" } });
    }
  });
  it("does not treat /menu as /me", async () => {
    const d = await run("http://localhost:3000/menu/today");
    expect(d.kind).not.toBe("redirect");
  });
});

describe("front door: cookies", () => {
  const consent = encodeURIComponent(JSON.stringify({ v: 1, analytics: true, at: 1 }));
  const names = (d: FrontDoorDecision) => d.setCookies.map((c) => c.name);

  it("remembers a referral code from ?ref= and from the friend page", async () => {
    expect(await run("http://localhost:3000/pricing?ref=ABCD23")).toMatchObject({ setCookies: [expect.objectContaining({ name: "tg_ref" })] });
    expect(names(await run("http://localhost:3000/refer/ABCD23"))).toContain("tg_ref");
  });
  it("sets the mode cookie and forwards it on the first render", async () => {
    const d = await run("http://localhost:3000/pricing?mode=healthy", { cookies: { other: "1" }, headers: { cookie: "other=1" } });
    expect(d.setCookies).toContainEqual(expect.objectContaining({ name: "tg_mode", value: "healthy" }));
    expect(header(d, "cookie")).toContain("tg_mode=healthy");
    expect(header(d, "cookie")).toContain("other=1");
  });
  it("stores UTM tags only for a visitor who accepted analytics", async () => {
    expect(names(await run("http://localhost:3000/pricing?utm_source=ad", { cookies: { tg_consent: consent } }))).toContain("tg_utm");
    expect(names(await run("http://localhost:3000/pricing?utm_source=ad"))).not.toContain("tg_utm");
  });
  it("keeps the signed-in hint in step with the session cookie", async () => {
    const hint = (d: FrontDoorDecision) => d.setCookies.find((c) => c.name === "tg_signed_in");
    expect(hint(await run("http://localhost:3000/me", { cookies: { [SESSION]: "x" } }))?.value).toBe("1");
    expect(hint(await run("http://localhost:3000/pricing", { cookies: { tg_signed_in: "1" } }))?.value).toBe("");
    expect(hint(await run("http://localhost:3000/me", { cookies: { [SESSION]: "x", tg_signed_in: "1" } }))).toBeUndefined();
  });
  it("keeps cookies on a redirect", async () => {
    const d = await run("http://localhost:3000/dashboard?ref=ABCD23");
    expect(d.kind).toBe("redirect");
    expect(names(d)).toContain("tg_ref");
  });
});
