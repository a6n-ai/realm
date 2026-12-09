// proxy.ts, ported as a function on Request. proxy.ts stays until the Next build is deleted (PR 2).
const SESSION_COOKIES = ["better-auth.session_token", "__Secure-better-auth.session_token"];

const RESOLUTION_EXEMPT = ["/api", "/dashboard", "/me", "/no-access", "/login", "/signup", "/forgot-password", "/set-password"];

export const PUBLIC_API = [
  "/api/auth",
  // GET serves class photos to anonymous visitors. POST /api/files/upload still
  // requires studioSession:update inside the handler.
  "/api/files",
  // Warm-up ping before demos; returns "ok", no data.
  "/api/health",
];

export const PROTECTED_PREFIXES = ["/dashboard", "/me", "/no-access"];

// next.config.ts redirects(); Next ran them before proxy.ts, and kept the query.
const OLD_ADDRESSES: Record<string, string> = {
  "/about": "/the-place",
  "/programs": "/whats-on",
  "/events": "/whats-on",
  "/parties": "/birthdays",
};

// proxy.ts's matcher skipped these, so they never reached the org lookup or the session checks.
const STATIC = /^\/(?:_next\/static|_next\/image|favicon\.ico$|sitemap\.xml$|robots\.txt$)|\.(?:svg|json|png|ico|jpg|jpeg|webp|woff|woff2|txt|xml)$/;

const ORG_HEADER = "x-realm-org-id";
const SERVER_FN = "/_serverFn/";

export type OrgSnapshot = { byCode: Map<string, string>; defaultId: string | null; at: number };
export type FrontDoorDeps = { orgs: () => Promise<OrgSnapshot> };

const under = (pathname: string, prefixes: string[]) => prefixes.find((p) => pathname === p || pathname.startsWith(`${p}/`));

function cookieJar(header: string | null): Map<string, string> {
  const jar = new Map<string, string>();
  for (const part of (header ?? "").split(/;\s*/)) {
    const i = part.indexOf("=");
    if (i <= 0) continue;
    const name = part.slice(0, i).trim();
    if (jar.has(name)) continue;
    let value = part.slice(i + 1);
    try {
      value = decodeURIComponent(value);
    } catch {
      // A client-sent value can be any bytes; keep it raw rather than failing the request.
    }
    jar.set(name, value);
  }
  return jar;
}

function unauthorized(): Response {
  const body = { type: "about:blank", title: "Unauthorized", status: 401, detail: "Authentication required" };
  return new Response(JSON.stringify(body), { status: 401, headers: { "content-type": "application/problem+json" } });
}

/** Server-function calls POST to /_serverFn/<id>, not to the page's URL, so the page's path is the same-origin Referer's. */
function resolutionPath(request: Request, url: URL): string | null {
  if (!url.pathname.startsWith(SERVER_FN)) return url.pathname;
  const referer = request.headers.get("referer");
  if (!referer) return null;
  try {
    const from = new URL(referer);
    return from.origin === url.origin ? from.pathname : null;
  } catch {
    return null;
  }
}

/** A Response to send now, or the Request to hand to the router (the client's x-realm-org-id replaced by the resolved one). */
export async function frontDoor(request: Request, { orgs }: FrontDoorDeps): Promise<Request | Response> {
  const url = new URL(request.url);
  const { pathname } = url;

  const moved = OLD_ADDRESSES[pathname];
  if (moved) return new Response(null, { status: 308, headers: { location: moved + url.search } });

  const headers = new Headers(request.headers);
  headers.delete(ORG_HEADER);
  const forward = () => new Request(request, { headers });
  if (STATIC.test(pathname)) return forward();

  const jar = cookieJar(request.headers.get("cookie"));
  const hasSession = SESSION_COOKIES.some((name) => jar.has(name));

  const orgPath = resolutionPath(request, url);
  if (orgPath !== null && !under(orgPath, RESOLUTION_EXEMPT)) {
    const segment = orgPath.split("/")[1] || null;
    const { byCode, defaultId } = await orgs();
    const picked = jar.get("franchise") ?? null;
    const resolved = (segment ? byCode.get(segment) : undefined) ?? (picked ? byCode.get(picked) : undefined) ?? defaultId ?? undefined;
    if (resolved) headers.set(ORG_HEADER, resolved);
  }

  if (pathname.startsWith("/api")) {
    if (!under(pathname, PUBLIC_API) && !hasSession) return unauthorized();
    return forward();
  }
  if (under(pathname, PROTECTED_PREFIXES) && !hasSession) {
    const login = new URL("/login", url.origin);
    login.searchParams.set("callbackUrl", pathname);
    // NextResponse.redirect's default status, as proxy.ts sent.
    return Response.redirect(login, 307);
  }
  return forward();
}

/** frontDoor around the router: a Response is returned as is, a protected page's or server function's response is never cached. */
export async function runFrontDoor(
  request: Request,
  { orgs, handler }: FrontDoorDeps & { handler: (request: Request) => Promise<Response> },
): Promise<Response> {
  const out = await frontDoor(request, { orgs });
  if (out instanceof Response) return out;
  const res = await handler(out);
  const { pathname } = new URL(request.url);
  // Client navigations fetch protected loader JSON through /_serverFn/*; Next's RSC fetches got no-store from proxy.
  if (!under(pathname, PROTECTED_PREFIXES) && !pathname.startsWith("/_serverFn/")) return res;
  // A fetched response has immutable headers: copy before adding ours.
  const marked = new Response(res.body, res);
  marked.headers.set("Cache-Control", "no-store, must-revalidate");
  return marked;
}
