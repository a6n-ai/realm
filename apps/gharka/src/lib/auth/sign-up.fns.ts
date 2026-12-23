import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import { env } from "cloudflare:workers";
import { open } from "../guarded.fns";
import type { SignUpInput } from "./schemas";
import { signUpFromRequest } from "./sign-up";

// The site key is public: the widget needs it in the browser.
export const getSignUpConfigFn = createServerFn({ method: "GET" }).handler(() => ({ siteKey: env.TURNSTILE_SITE_KEY ?? "" }));

// No parsing here: signUpCustomer validates, so bad input answers { code: "invalid" } instead of a thrown 400.
export const signUpFn = createServerFn({ method: "POST" })
  .validator((data: SignUpInput) => data)
  .handler(({ data }) => open(() => signUpFromRequest(env, getRequestHeaders(), data)));
