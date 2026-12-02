import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { db } from "./db/client";
import { organization } from "./db/schema";
import { cachedOrgs, frontDoor, type FrontDoorDecision, type OrgSnapshot } from "./lib/routing/front-door";
import { isTest } from "@/lib/runtime/env";

// Next 16 proxy: the rules live in lib/routing/front-door.ts (framework-neutral, shared with the TanStack Worker);
// this file only adapts them to NextRequest and NextResponse. Proxy defaults to the Node.js runtime, so a real DB
// query is fine. The session check here is OPTIMISTIC (cookie presence); the authoritative role checks live in the
// dashboard layout and pages.
const orgs = cachedOrgs(
  async (): Promise<OrgSnapshot> => {
    const rows = await db
      .select({ id: organization.id, clientCode: organization.clientCode, isDefault: organization.isDefaultLocation })
      .from(organization);
    const byCode = new Map<string, string>();
    for (const r of rows) if (r.clientCode) byCode.set(r.clientCode, r.id);
    return { byCode, defaultId: rows.find((r) => r.isDefault)?.id ?? null };
  },
  // Tests rewrite org rows between requests, so they always read fresh.
  isTest() ? 0 : 60_000,
);

function toResponse(d: FrontDoorDecision, request: NextRequest): NextResponse {
  switch (d.kind) {
    case "respond":
      return new NextResponse(d.body, { status: d.status, headers: d.headers });
    case "redirect":
      return NextResponse.redirect(d.location, d.status);
    case "rewrite":
      return NextResponse.rewrite(new URL(d.to, request.url), { ...(d.status ? { status: d.status } : {}), request: { headers: d.requestHeaders } });
    case "next":
      return NextResponse.next({ request: { headers: d.requestHeaders } });
  }
}

export async function proxy(request: NextRequest) {
  const decision = await frontDoor({
    method: request.method,
    url: new URL(request.nextUrl.href),
    headers: request.headers,
    cookies: { get: (name) => request.cookies.get(name)?.value, has: (name) => request.cookies.has(name) },
    orgs,
  });
  const res = toResponse(decision, request);
  for (const [name, value] of Object.entries(decision.headers)) res.headers.set(name, value);
  for (const c of decision.setCookies) res.cookies.set(c.name, c.value, c.options);
  return res;
}

export const config = {
  // The first entry skips static-looking paths. On the public hosts the second entry runs the proxy for
  // those too, so frontDoor can 302 non-allowlisted ones (/wp-content/x.jpg, /manifest.json).
  // A matcher must be a static literal, so the hosts are spelled out; keep in step with BETTER_AUTH_URL.
  // Was scoped to /dashboard, /me, /api only. Broadened to everything (minus
  // static assets) so the URL-segment org resolver also runs on public
  // customer-facing routes, not just the guarded ones.
  matcher: [
    "/site/:path*",
    "/((?!_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt|.*\\.(?:svg|json|png|ico|jpg|jpeg|webp|woff|woff2|txt|xml)$).*)",
    { source: "/:path*", has: [{ type: "header", key: "host", value: "(www\\.|health\\.)?tiffingrab\\.ca" }] },
  ],
};
