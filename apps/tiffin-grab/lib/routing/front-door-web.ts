import { frontDoor, type CookieSet, type FrontDoorInput } from "./front-door";
import { LINK_HEADERS, oldAddress } from "./old-addresses";

function cookieReader(header: string | null): FrontDoorInput["cookies"] {
  const jar = new Map<string, string>();
  for (const part of (header ?? "").split(/;\s*/)) {
    const i = part.indexOf("=");
    if (i <= 0) continue;
    const name = part.slice(0, i).trim();
    if (jar.has(name)) continue; // the first of a duplicated name wins, as the `cookie` package does
    let value = part.slice(i + 1);
    try {
      value = decodeURIComponent(value);
    } catch {
      // A client-sent value can be any bytes; keep it raw rather than failing the request.
    }
    jar.set(name, value);
  }
  return { get: (name) => jar.get(name), has: (name) => jar.has(name) };
}

// RFC 6265 attribute names, in the order browsers' tools expect.
export function serializeCookie({ name, value, options }: CookieSet): string {
  const o = options as { path?: string; domain?: string; maxAge?: number; sameSite?: string; secure?: boolean; httpOnly?: boolean };
  const parts = [`${name}=${encodeURIComponent(value)}`];
  if (o.path) parts.push(`Path=${o.path}`);
  if (o.domain) parts.push(`Domain=${o.domain}`);
  if (o.maxAge !== undefined) parts.push(`Max-Age=${o.maxAge}`);
  if (o.sameSite) parts.push(`SameSite=${o.sameSite[0]!.toUpperCase()}${o.sameSite.slice(1)}`);
  if (o.secure) parts.push("Secure");
  if (o.httpOnly) parts.push("HttpOnly");
  return parts.join("; ");
}

/** Runs the front door for a Workers `fetch` request and applies its decision around `handler` (the app). */
export async function runFrontDoor(
  request: Request,
  deps: { orgs: FrontDoorInput["orgs"]; handler: (request: Request) => Promise<Response> },
): Promise<Response> {
  const url = new URL(request.url);
  // Before the front door, as Next runs redirects() ahead of proxy.ts.
  const moved = oldAddress(url);
  if (moved) return new Response(null, { status: moved.status, headers: { location: moved.location } });
  const d = await frontDoor({ method: request.method, url, headers: request.headers, cookies: cookieReader(request.headers.get("cookie")), orgs: deps.orgs });
  let res: Response;
  switch (d.kind) {
    case "respond":
      res = new Response(d.body, { status: d.status });
      break;
    case "redirect":
      res = new Response(null, { status: d.status, headers: { location: d.location } });
      break;
    case "rewrite": {
      // /site/<org> exists only in the Next build. TanStack's routes are the visitor's own URLs, so its router agrees
      // with the address bar; the page reads the org from x-realm-org-id and the site from the Host.
      if (d.to.startsWith("/site/")) {
        res = await deps.handler(new Request(request, { headers: d.requestHeaders }));
        break;
      }
      const target = new URL(d.to, url);
      if (!target.search) target.search = url.search; // the page still reads the visitor's ?query
      res = await deps.handler(new Request(target, new Request(request, { headers: d.requestHeaders })));
      if (d.status) res = new Response(res.body, { status: d.status, headers: res.headers });
      break;
    }
    case "next":
      res = await deps.handler(new Request(request, { headers: d.requestHeaders }));
      break;
  }
  // A fetched response has immutable headers: copy before adding the decision's.
  const out = new Response(res.body, res);
  for (const [name, value] of Object.entries(d.headers)) out.headers.set(name, value);
  for (const cookie of d.setCookies) out.headers.append("set-cookie", serializeCookie(cookie));
  const link = LINK_HEADERS[url.pathname];
  if (link) out.headers.set("link", link);
  return out;
}
