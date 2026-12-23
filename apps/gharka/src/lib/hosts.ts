export const APP_PREFIX = "/app";

const KEPT_PREFIXES = ["/api/", "/_serverFn/", "/assets/", "/@", "/src/", "/node_modules/"];
const KEPT_PATHS = ["/robots.txt", "/sitemap.xml"];

export function isAppHost(hostname: string): boolean {
  return hostname.startsWith("app.");
}

/**
 * The cross-fade between public pages; off on the app host. Decided per host, not per navigation:
 * a browser without view-transition types never calls `types` and would fade the staff console too.
 */
export function pageTransition(hostname: string | undefined) {
  if (!hostname || isAppHost(hostname)) return false;
  return { types: ({ pathChanged }: { pathChanged: boolean }) => (pathChanged ? ["page"] : false) };
}

const under = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);

function withPath(url: URL, pathname: string): URL {
  const next = new URL(url);
  next.pathname = pathname;
  return next;
}

export function toInternal(url: URL): URL {
  const { pathname } = url;
  if (!isAppHost(url.hostname) || KEPT_PATHS.includes(pathname) || KEPT_PREFIXES.some((p) => pathname.startsWith(p))) return url;
  return withPath(url, APP_PREFIX + pathname);
}

export function toPublic(url: URL): URL {
  if (!isAppHost(url.hostname) || !under(url.pathname, APP_PREFIX)) return url;
  return withPath(url, url.pathname.slice(APP_PREFIX.length) || "/");
}

// What a customer needs to sign in from the stepper. Staff password sign-in and everything else stays on the app host.
const PUBLIC_AUTH = ["/api/auth/email-otp/send-verification-otp", "/api/auth/sign-in/email-otp"];

export function refusedOnPublicHost(url: URL): boolean {
  if (isAppHost(url.hostname)) return false;
  // The router matches the decoded path without case, so compare the same way.
  const pathname = url.pathname
    .replace(/%([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\/{2,}/g, "/")
    .toLowerCase();
  return under(pathname, APP_PREFIX) || (under(pathname, "/api/auth") && !PUBLIC_AUTH.includes(pathname));
}
