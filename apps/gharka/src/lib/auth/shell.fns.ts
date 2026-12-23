import { LAST_USER_COOKIE, maskEmail, parseLastUser } from "@foundry/auth/last-user";
import { createServerFn } from "@tanstack/react-start";
import { getCookie, getRequestHeaders } from "@tanstack/react-start/server";
import { env } from "cloudflare:workers";
import { fail } from "../guarded.fns";
import { validate } from "../schemas";
import { setPasswordSchema } from "./schemas";
import { type SetPasswordResult, setPasswordCore } from "./set-password";
import { loadShell, type Shell } from "./shell";
import { loadViewer, type Viewer } from "./viewer";

// Null means signed out (or removed): the layout turns that into a redirect to /app/login.
export const getShell = createServerFn({ method: "GET" }).handler(async (): Promise<Shell | null> => {
  try {
    return await loadShell(env, getRequestHeaders());
  } catch (err) {
    return fail(err);
  }
});

// The public header's "signed in" chip. Never throws: a failed lookup reads as signed out.
export const getViewer = createServerFn({ method: "GET" }).handler((): Promise<Viewer | null> => loadViewer(env, getRequestHeaders()));

// Who last signed in on this device, for "Welcome back". From a cookie with no token in it.
export const getLastUser = createServerFn({ method: "GET" }).handler(() => {
  const last = parseLastUser(getCookie(LAST_USER_COOKIE));
  return last ? { ...last, maskedEmail: maskEmail(last.email) } : null;
});

export const setPasswordFn = createServerFn({ method: "POST" })
  .validator(validate(setPasswordSchema))
  .handler(async ({ data }): Promise<SetPasswordResult> => {
    try {
      return await setPasswordCore(env, getRequestHeaders(), data.password);
    } catch (err) {
      return fail(err);
    }
  });
