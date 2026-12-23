import { describe, expect, it } from "vitest";
import { frontDoor, runFrontDoor, type OrgSnapshot } from "../front-door";

const snapshot: OrgSnapshot = { byCode: new Map([["acme", "org-acme"], ["fresh", "org-fresh"]]), defaultId: "org-default", at: 0 };
const orgs = async () => snapshot;
const ORIGIN = "https://xplorers.test";

function req(path: string, init: { headers?: Record<string, string>; method?: string } = {}) {
  return new Request(`${ORIGIN}${path}`, { method: init.method ?? "GET", headers: init.headers });
}

async function pass(path: string, headers: Record<string, string> = {}) {
  const out = await frontDoor(req(path, { headers }), { orgs });
  expect(out).toBeInstanceOf(Request);
  return (out as Request).headers.get("x-realm-org-id");
}

describe("frontDoor org resolution", () => {
  it("strips a client x-realm-org-id and sets the resolved one", async () => {
    expect(await pass("/whats-on", { "x-realm-org-id": "forged" })).toBe("org-default");
  });

  it("strips a client header on exempt paths and sets none", async () => {
    const out = (await frontDoor(req("/login", { headers: { "x-realm-org-id": "forged" } }), { orgs })) as Request;
    expect(out.headers.has("x-realm-org-id")).toBe(false);
  });

  it("strips a client header on static assets too", async () => {
    const out = (await frontDoor(req("/robots.txt", { headers: { "x-realm-org-id": "forged" } }), { orgs })) as Request;
    expect(out.headers.has("x-realm-org-id")).toBe(false);
  });

  it("resolves the org from the path segment, then the franchise cookie, then the default", async () => {
    expect(await pass("/acme/whats-on", { cookie: "franchise=fresh" })).toBe("org-acme");
    expect(await pass("/whats-on", { cookie: "franchise=fresh" })).toBe("org-fresh");
    expect(await pass("/whats-on", { cookie: "franchise=nope" })).toBe("org-default");
    expect(await pass("/whats-on")).toBe("org-default");
  });

  it("sets no header on exempt prefixes", async () => {
    for (const p of ["/api/health", "/me", "/dashboard/x", "/no-access", "/login", "/signup", "/forgot-password", "/set-password"]) {
      const out = await frontDoor(req(p, { headers: { cookie: "better-auth.session_token=s" } }), { orgs });
      expect((out as Request).headers.has("x-realm-org-id")).toBe(false);
    }
  });
});

describe("frontDoor protection", () => {
  it("redirects a protected page with no session cookie to the login callback", async () => {
    const out = (await frontDoor(req("/dashboard/x"), { orgs })) as Response;
    expect(out.status).toBe(307);
    const loc = new URL(out.headers.get("location")!);
    expect(loc.origin).toBe(ORIGIN);
    expect(loc.pathname + loc.search).toBe("/login?callbackUrl=%2Fdashboard%2Fx");
  });

  it("lets a protected page through with either session cookie", async () => {
    for (const cookie of ["better-auth.session_token=s", "__Secure-better-auth.session_token=s"]) {
      expect(await frontDoor(req("/me", { headers: { cookie } }), { orgs })).toBeInstanceOf(Request);
    }
  });

  it("answers 401 problem+json for a private api path with no cookie", async () => {
    const out = (await frontDoor(req("/api/notifications"), { orgs })) as Response;
    expect(out.status).toBe(401);
    expect(out.headers.get("content-type")).toBe("application/problem+json");
    expect(await out.json()).toEqual({ type: "about:blank", title: "Unauthorized", status: 401, detail: "Authentication required" });
  });

  it("answers 401 for every private route handler with no cookie", async () => {
    for (const p of ["/api/discounts", "/api/discounts/d_1", "/api/discounts/query", "/api/realtime", "/api/realtime/token"]) {
      expect(((await frontDoor(req(p), { orgs })) as Response).status, p).toBe(401);
    }
  });

  it("lets public api paths through without a cookie", async () => {
    for (const p of ["/api/health", "/api/auth/get-session", "/api/files/x.png"]) {
      expect(await frontDoor(req(p), { orgs })).toBeInstanceOf(Request);
    }
  });

  it("does not treat a lookalike prefix as protected or public", async () => {
    expect(await frontDoor(req("/dashboards"), { orgs })).toBeInstanceOf(Request);
    expect(await frontDoor(req("/api/healthz"), { orgs })).toBeInstanceOf(Response);
  });
});

describe("frontDoor old addresses", () => {
  it.each([
    ["/about", "/the-place"],
    ["/programs", "/whats-on"],
    ["/events", "/whats-on"],
    ["/parties", "/birthdays"],
  ])("%s answers 308 to %s", async (from, to) => {
    const out = (await frontDoor(req(`${from}?x=1`), { orgs })) as Response;
    expect(out.status).toBe(308);
    expect(out.headers.get("location")).toBe(`${to}?x=1`);
  });
});

describe("frontDoor /_serverFn", () => {
  const sfn = (referer?: string, extra: Record<string, string> = {}) =>
    pass("/_serverFn/abc", { ...(referer ? { referer } : {}), ...extra });

  it("strips the client header and sets none without a Referer", async () => {
    expect(await sfn(undefined, { "x-realm-org-id": "forged" })).toBeNull();
  });

  it("resolves like the hard load of the Referer path", async () => {
    expect(await sfn(`${ORIGIN}/dashboard/x`)).toBe(await pass("/dashboard/x", { cookie: "better-auth.session_token=s" }));
    expect(await sfn(`${ORIGIN}/acme/whats-on`)).toBe("org-acme");
    expect(await sfn(`${ORIGIN}/acme/whats-on`)).toBe(await pass("/acme/whats-on"));
    expect(await sfn(`${ORIGIN}/whats-on`, { cookie: "franchise=fresh" })).toBe("org-fresh");
  });

  it("ignores a cross-origin Referer and a malformed one", async () => {
    expect(await sfn("https://evil.test/acme/whats-on", { "x-realm-org-id": "forged" })).toBeNull();
    expect(await sfn("not a url")).toBeNull();
  });

  it("does not redirect or 401 a server-function call", async () => {
    expect(await frontDoor(req("/_serverFn/abc", { method: "POST" }), { orgs })).toBeInstanceOf(Request);
  });
});

describe("runFrontDoor", () => {
  const handler = async () => new Response("page", { headers: { "content-type": "text/html" } });

  it("marks protected pages no-store, must-revalidate", async () => {
    for (const p of ["/dashboard", "/me/x", "/no-access"]) {
      const res = await runFrontDoor(req(p, { headers: { cookie: "better-auth.session_token=s" } }), { orgs, handler });
      expect(res.headers.get("cache-control")).toBe("no-store, must-revalidate");
    }
  });

  it("marks server function responses no-store (their JSON feeds protected pages on client navigation)", async () => {
    const res = await runFrontDoor(req("/_serverFn/abc123", { headers: { cookie: "better-auth.session_token=s" } }), { orgs, handler });
    expect(res.headers.get("cache-control")).toBe("no-store, must-revalidate");
  });

  it("leaves public pages without a cache-control it set", async () => {
    const res = await runFrontDoor(req("/whats-on"), { orgs, handler });
    expect(res.headers.get("cache-control")).toBeNull();
  });

  it("returns the decision's response without calling the handler", async () => {
    const res = await runFrontDoor(req("/about"), { orgs, handler: async () => { throw new Error("unreachable"); } });
    expect(res.status).toBe(308);
  });

  it("hands the handler the request with the resolved header only", async () => {
    let seen: string | null = "unset";
    await runFrontDoor(req("/acme/x", { headers: { "x-realm-org-id": "forged" } }), {
      orgs,
      handler: async (r) => { seen = r.headers.get("x-realm-org-id"); return new Response("ok"); },
    });
    expect(seen).toBe("org-acme");
  });
});
