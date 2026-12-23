import { isNotFound, isRedirect } from "@tanstack/react-router";
import { isForbiddenError } from "@/lib/web/navigation";
import { createCsrfMiddleware, createMiddleware, createStart } from "@tanstack/react-start";
import { maskedError } from "./lib/mask-error";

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

// Better Auth checks origins on its own routes.
const OWN_CHECK = /^\/api\/auth\//;
const SESSION_COOKIES = ["better-auth.session_token", "__Secure-better-auth.session_token"];
const hasSession = (cookie: string) => cookie.split(";").some((c) => SESSION_COOKIES.includes(c.split("=")[0]!.trim()));

// SameSite=Lax stops other sites, not sibling a6n.ai hosts (same site), so their POST would carry the session cookie.
// Every path, not just /api/: the router decodes and ignores case, so a prefix test could be walked around.
export const cookieOriginMiddleware = createCsrfMiddleware({
  filter: ({ request, handlerType }) =>
    handlerType === "router" && !["GET", "HEAD", "OPTIONS"].includes(request.method) && hasSession(request.headers.get("cookie") ?? "") && !OWN_CHECK.test(new URL(request.url).pathname),
  origin: (origin, { request }) => origin === new URL(request.url).origin,
  secFetchSite: (site, { request }) => site === "same-origin" || site === "none" || request.headers.get("origin") === new URL(request.url).origin,
  allowRequestsWithoutOriginCheck: true,
});

export const startInstance = createStart(() => ({ requestMiddleware: [csrfMiddleware, cookieOriginMiddleware], functionMiddleware: [logFailures] }));
