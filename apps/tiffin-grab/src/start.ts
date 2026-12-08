import { isNotFound, isRedirect } from "@tanstack/react-router";
import { isForbiddenError } from "./shims/next-navigation";
import { createCsrfMiddleware, createMiddleware, createStart } from "@tanstack/react-start";
import { maskedError } from "./lib/mask-error";
import { SESSION_COOKIES } from "@/lib/auth/cookie-prefix";
import { cookieDomain, corsOrigins } from "@/lib/runtime/env";

// Logs each failure once with the function's name; the browser gets only what maskedError allows.
const logFailures = createMiddleware({ type: "function" }).server(async ({ next, serverFnMeta }) => {
  try {
    return await next();
  } catch (err) {
    if (!isRedirect(err) && !isNotFound(err) && !isForbiddenError(err)) console.error(`server fn ${serverFnMeta.name} failed`, err);
    throw maskedError(err);
  }
});

// A custom start instance drops TanStack's default CSRF protection for server functions, so add it back.
export const csrfMiddleware = createCsrfMiddleware({ filter: (ctx) => ctx.handlerType === "serverFn" });

// The same hosts Better Auth trusts, plus the ones CORS already lets in.
function trusted(origin: string, { request }: { request: Request }): boolean {
  const domain = cookieDomain();
  const own = [new URL(request.url).origin, ...(domain ? [`https://${domain}`, `https://health.${domain}`] : [])];
  return [...own, ...(corsOrigins() ?? "").split(",").map((o) => o.trim()).filter(Boolean)].includes(origin);
}

// Better Auth checks origins itself (sign-out comes from the apex); the public API takes no session.
const OWN_CHECK = /^\/api\/(?:auth|public)\//;
const hasSession = (cookie: string) => cookie.split(";").some((c) => SESSION_COOKIES.includes(c.split("=")[0]!.trim()));

// The session cookie spans every subdomain, so SameSite does not stop a sibling's POST. Every path, not just /api/:
// the router decodes and ignores case, so a prefix test could be walked around.
export const cookieOriginMiddleware = createCsrfMiddleware({
  filter: ({ request, handlerType }) =>
    handlerType === "router" && !["GET", "HEAD", "OPTIONS"].includes(request.method) && hasSession(request.headers.get("cookie") ?? "") && !OWN_CHECK.test(new URL(request.url).pathname),
  origin: trusted,
  secFetchSite: (site, ctx) => site === "same-origin" || site === "none" || trusted(ctx.request.headers.get("origin") ?? "", ctx),
  allowRequestsWithoutOriginCheck: true,
});

export const startInstance = createStart(() => ({ requestMiddleware: [csrfMiddleware, cookieOriginMiddleware], functionMiddleware: [logFailures] }));
