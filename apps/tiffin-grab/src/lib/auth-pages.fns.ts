import { createServerFn } from "@tanstack/react-start";
import { cookies } from "@/lib/web/headers";
import { z } from "zod";
import { LAST_USER_COOKIE } from "@foundry/auth";
import { noAccessGate, setPasswordGate } from "@/lib/auth/auth-gates";
import { isLocked } from "@/lib/auth/lock";
import { loginPageData } from "@/lib/auth/login.page-data";
import { openCode } from "@/lib/auth/magic-code";
import { getSession } from "@/lib/auth/session.d1";
import { siteOrigin } from "@/lib/runtime/env";
import { publicAccess } from "./guarded";

export const loadLogin = createServerFn({ method: "GET" }).handler(async () => {
  publicAccess("the sign-in screen; it answers only about the visitor's own session and cookies");
  const session = await getSession();
  const data = loginPageData({
    role: session?.user?.role ?? null,
    locked: Boolean(session?.user) && (await isLocked()),
    lastUserCookie: (await cookies()).get(LAST_USER_COOKIE)?.value,
  });
  return { ...data, origin: siteOrigin() };
});

export const loadMagicCode = createServerFn({ method: "GET" })
  .validator((raw: unknown) => z.object({ t: z.string().optional() }).parse(raw))
  .handler(async ({ data }) => {
    publicAccess("the code email's copy page; only the sealed token opens a code, and it expires");
    return { code: data.t ? openCode(data.t) : null };
  });

export const checkSetPassword = createServerFn({ method: "GET" }).handler(async () => {
  publicAccess("the gate sends anyone without a session, or with a password already, elsewhere");
  await setPasswordGate();
});

export const loadNoAccess = createServerFn({ method: "GET" }).handler(async () => {
  publicAccess("the gate sends a visitor without a session to sign in; it names only the session's own email");
  return noAccessGate();
});
