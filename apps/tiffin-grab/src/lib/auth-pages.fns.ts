import { createServerFn } from "@tanstack/react-start";
import { cookies } from "next/headers";
import { z } from "zod";
import { LAST_USER_COOKIE } from "@foundry/auth";
import { isLocked } from "@/lib/auth/lock";
import { loginPageData } from "@/lib/auth/login.page-data";
import { openCode } from "@/lib/auth/magic-code";
import { getSession } from "@/lib/auth/session";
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
