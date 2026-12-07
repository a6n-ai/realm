import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "./db/client";
import { organization } from "./db/schema";
import { proxy } from "./proxy";

// NextResponse.next({ request: { headers } }) forwards headers to the
// downstream Server Component request by re-encoding them onto the *response*
// as `x-middleware-request-<key>` (see next/dist/server/web/spec-extension/
// response.js `handleMiddlewareField`) — the framework decodes these back
// into the real request headers server-side. That's what we assert on here.
describe("proxy URL-based org resolution", () => {
  let matchedOrgId: string;
  let defaultOrgId: string;

  beforeAll(async () => {
    const [matched] = await db
      .insert(organization)
      .values({ name: "Test Client", clientCode: "testclient123" })
      .returning({ id: organization.id });
    matchedOrgId = matched.id;

    const [fallback] = await db
      .insert(organization)
      .values({ name: "Default Client", clientCode: "defaultclient123", isDefaultLocation: true })
      .returning({ id: organization.id });
    defaultOrgId = fallback.id;
  });

  afterAll(async () => {
    await db.delete(organization).where(eq(organization.id, matchedOrgId));
    await db.delete(organization).where(eq(organization.id, defaultOrgId));
  });

  it("sets x-realm-org-id when the URL segment matches a clientCode", async () => {
    const req = new NextRequest("http://localhost/testclient123/menu");
    const res = await proxy(req);
    expect(res?.headers.get("x-middleware-request-x-realm-org-id")).toBe(matchedOrgId);
  });

  it("strips a client-supplied x-realm-org-id on /dashboard instead of forwarding it", async () => {
    const req = new NextRequest("http://localhost/dashboard/orders", {
      headers: { cookie: "tiffingrab.session_token=fake", "x-realm-org-id": matchedOrgId },
    });
    const res = await proxy(req);
    expect(res?.headers.get("x-middleware-request-x-realm-org-id")).toBeNull();
  });

  it("strips a client-supplied x-realm-org-id on /api instead of forwarding it", async () => {
    const req = new NextRequest("http://localhost/api/auth/session", {
      headers: { "x-realm-org-id": matchedOrgId },
    });
    const res = await proxy(req);
    expect(res?.headers.get("x-middleware-request-x-realm-org-id")).toBeNull();
  });

  it("falls back to the default-location org when the segment matches nothing", async () => {
    // Other seeded rows may also carry isDefaultLocation=true; the resolver
    // picks whichever the DB returns first, so scope this assertion to a
    // fixture-only org set by suppressing every other default beforehand.
    // Safe table-wide UPDATE: vitest.config.ts's `fileParallelism: false`
    // means no other test file is touching this table concurrently, and only
    // the ids this block tracks get restored (see withNoDefaultOrg above).
    const otherDefaults = await db
      .select({ id: organization.id })
      .from(organization)
      .where(eq(organization.isDefaultLocation, true));
    await db
      .update(organization)
      .set({ isDefaultLocation: false })
      .where(eq(organization.isDefaultLocation, true));
    await db.update(organization).set({ isDefaultLocation: true }).where(eq(organization.id, defaultOrgId));
    try {
      const req = new NextRequest("http://localhost/nosuchcode/menu");
      const res = await proxy(req);
      expect(res?.headers.get("x-middleware-request-x-realm-org-id")).toBe(defaultOrgId);
    } finally {
      for (const { id } of otherDefaults) {
        await db.update(organization).set({ isDefaultLocation: true }).where(eq(organization.id, id));
      }
    }
  });

  // The dev DB may carry a real seeded default-location brand org (Task 2's
  // backfill — see db/seed-brand-org.ts), so simulating "no default exists"
  // has no way around suppressing every currently-true row: the resolver's
  // fallback query has no per-test scoping to key off. That table-wide UPDATE
  // is safe here because vitest.config.ts sets `fileParallelism: false` for
  // this suite — test files run one at a time, never racing each other on
  // this table — so the only tracked ids restored are the exact rows this
  // helper flipped, not a blanket "restore everything" that could clobber a
  // concurrently-running file's own state.
  async function withNoDefaultOrg<T>(fn: () => Promise<T>): Promise<T> {
    const existingDefaults = await db
      .select({ id: organization.id })
      .from(organization)
      .where(eq(organization.isDefaultLocation, true));
    await db.update(organization).set({ isDefaultLocation: false }).where(eq(organization.isDefaultLocation, true));
    try {
      return await fn();
    } finally {
      for (const { id } of existingDefaults) {
        await db.update(organization).set({ isDefaultLocation: true }).where(eq(organization.id, id));
      }
    }
  }

  it("remembers a ?ref= share code in a 30-day cookie", async () => {
    const res = await proxy(new NextRequest("http://localhost/?ref=abcd 2345"));
    const set = res?.headers.get("set-cookie") ?? "";
    expect(set).toMatch(/tg_ref=ABCD2345/);
    expect(set).toMatch(/Max-Age=2592000/);
    expect(set).toMatch(/HttpOnly/i);
  });

  it("remembers a 6-character code, and the older 8-character ones", async () => {
    for (const code of ["YV5A4D", "YV5A4D5J"]) {
      const res = await proxy(new NextRequest(`http://localhost/subscribe?ref=${code.toLowerCase()}`));
      expect(res?.headers.get("set-cookie") ?? "").toMatch(new RegExp(`tg_ref=${code}`));
    }
  });

  it("ignores a ?ref= that isn't shaped like a code (marketing tags)", async () => {
    const res = await proxy(new NextRequest("http://localhost/?ref=instagram"));
    expect(res?.headers.get("set-cookie") ?? "").not.toMatch(/tg_ref/);
  });

  it("sets no referral cookie without ?ref=", async () => {
    const res = await proxy(new NextRequest("http://localhost/menu"));
    expect(res?.headers.get("set-cookie") ?? "").not.toMatch(/tg_ref/);
  });

  it("sends a signed-out /activate visitor to /login and back", async () => {
    const res = await proxy(new NextRequest("http://localhost/activate/SUB-ABC123"));
    expect(res?.status).toBe(307);
    const to = new URL(res!.headers.get("location")!);
    expect(to.pathname).toBe("/login");
    expect(to.searchParams.get("callbackUrl")).toBe("/activate/SUB-ABC123");
  });

  it("redirects to /locations when nothing matches and no default exists", async () => {
    await withNoDefaultOrg(async () => {
      const req = new NextRequest("http://localhost/nosuchcode/menu");
      const res = await proxy(req);
      expect(res?.status).toBe(307);
      expect(res?.headers.get("location")).toContain("/locations");
    });
  });

  it("redirects to /locations when the root is hit with no default org", async () => {
    await withNoDefaultOrg(async () => {
      const req = new NextRequest("http://localhost/");
      const res = await proxy(req);
      expect(res?.status).toBe(307);
      expect(res?.headers.get("location")).toContain("/locations");
    });
  });

  it("rewrites public paths to the resolved org", async () => {
    const rewriteOf = (res: Response) => new URL(res.headers.get("x-middleware-rewrite")!).pathname;
    const picked = await proxy(new NextRequest("http://localhost/menu", { headers: { cookie: "franchise=testclient123" } }));
    expect(rewriteOf(picked)).toBe(`/site/${matchedOrgId}/menu`);
    const root = await proxy(new NextRequest("http://localhost/", { headers: { cookie: "franchise=testclient123" } }));
    expect(rewriteOf(root)).toBe(`/site/${matchedOrgId}`);
    await withNoDefaultOrg(async () => {
      await db.update(organization).set({ isDefaultLocation: true }).where(eq(organization.id, defaultOrgId));
      try {
        const fallback = await proxy(new NextRequest("http://localhost/menu"));
        expect(rewriteOf(fallback)).toBe(`/site/${defaultOrgId}/menu`);
      } finally {
        await db.update(organization).set({ isDefaultLocation: false }).where(eq(organization.id, defaultOrgId));
      }
    });
  });

  it("rewrites /locations to the brand when no org resolves", async () => {
    await withNoDefaultOrg(async () => {
      const res = await proxy(new NextRequest("http://localhost/locations"));
      expect(new URL(res.headers.get("x-middleware-rewrite")!).pathname).toBe("/site/brand/locations");
    });
  });

  it("rejects external /site requests", async () => {
    const res = await proxy(new NextRequest("http://localhost/site/anything/menu"));
    expect(res.status).toBe(404);
    expect(res.headers.get("x-middleware-rewrite")).toBeNull();
  });

  it("keeps the referral cookie on rewritten public pages", async () => {
    const res = await proxy(new NextRequest("http://localhost/?ref=YV5A4D"));
    expect(res.headers.get("x-middleware-rewrite")).not.toBeNull();
    expect(res.headers.get("set-cookie") ?? "").toMatch(/tg_ref=YV5A4D/);
  });

  it("rewrites POST /contact (server action) to the org path", async () => {
    const post = await proxy(new NextRequest("http://localhost/contact", { method: "POST" }));
    expect(new URL(post.headers.get("x-middleware-rewrite")!).pathname).toMatch(/^\/site\/[^/]+\/contact$/);
  });

  it("saves tg_utm only for a visitor who accepted analytics", async () => {
    const accepted = encodeURIComponent(JSON.stringify({ v: 1, analytics: true, at: 1 }));
    const declined = encodeURIComponent(JSON.stringify({ v: 1, analytics: false, at: 1 }));
    const url = "http://localhost/?utm_source=fb&utm_medium=cpc";
    const yes = await proxy(new NextRequest(url, { headers: { cookie: `tg_consent=${accepted}` } }));
    expect(decodeURIComponent(yes.headers.get("set-cookie") ?? "")).toMatch(/tg_utm=\{"source":"fb","medium":"cpc"\}/);
    for (const cookie of [`tg_consent=${declined}`, ""]) {
      const no = await proxy(new NextRequest(url, { headers: cookie ? { cookie } : {} }));
      expect(no.headers.get("set-cookie") ?? "").not.toMatch(/tg_utm/);
    }
  });

  it("does not rewrite the weekly PDF", async () => {
    const pdf = await proxy(new NextRequest("http://localhost/menu/weekly/pdf"));
    expect(pdf.headers.get("x-middleware-rewrite")).toBeNull();
  });

  it.each(["http://localhost/api/map/style", "http://localhost/api/map/tiles/10/285/373"])(
    "serves %s to a signed-out visitor, leaving CORS to the route",
    async (url) => {
      const res = await proxy(new NextRequest(url, { headers: { origin: "https://tiffingrab.ca" } }));
      expect(res?.status).toBe(200);
      expect(res?.headers.get("access-control-allow-origin")).toBeNull();
    },
  );
});
