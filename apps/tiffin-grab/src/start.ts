import { isNotFound, isRedirect } from "@tanstack/react-router";
import { isForbiddenError } from "./shims/next-navigation";
import { createCsrfMiddleware, createMiddleware, createStart } from "@tanstack/react-start";
import { maskedError } from "./lib/mask-error";

// Every server function runs inside this, so each failure is logged once with the function's name, and the browser
// gets only what maskedError allows.
const logFailures = createMiddleware({ type: "function" }).server(async ({ next, serverFnMeta }) => {
  try {
    return await next();
  } catch (err) {
    if (!isRedirect(err) && !isNotFound(err) && !isForbiddenError(err)) console.error(`server fn ${serverFnMeta.name} failed`, err);
    throw maskedError(err);
  }
});

// A custom start instance drops TanStack Start's default CSRF protection for server functions, so it is added here.
// Server functions are public endpoints; this refuses cross-origin requests, and each function still checks permission.
export const csrfMiddleware = createCsrfMiddleware({ filter: (ctx) => ctx.handlerType === "serverFn" });

export const startInstance = createStart(() => ({ requestMiddleware: [csrfMiddleware], functionMiddleware: [logFailures] }));
