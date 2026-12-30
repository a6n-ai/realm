import { createServerFn } from "@tanstack/react-start";
import { eq } from "drizzle-orm";
import { LAST_USER_COOKIE, googleSignInEnabled } from "@foundry/auth";
import { db } from "@/db/d1/client";
import { users } from "@/db/d1/schema";
import { loginPageData } from "@/lib/auth/login.page-data";
import { noAccessPageData } from "@/lib/auth/no-access.page-data";
import { getSession } from "@/lib/auth/session";
import { setPasswordPageData } from "@/lib/auth/set-password.page-data";
import { cookies } from "@/lib/web/headers";
import { publicAccess } from "./guarded";

async function accountOf(publicId: string) {
  const [row] = await db
    .select({ status: users.status, passwordSet: users.passwordSet })
    .from(users)
    .where(eq(users.publicId, publicId))
    .limit(1);
  return row ?? null;
}

export const loadLogin = createServerFn({ method: "GET" }).handler(async () => {
  publicAccess("the sign-in screen; it answers only about the visitor's own session and cookies");
  const session = await getSession();
  const account = session?.user ? await accountOf(session.user.id) : null;
  return loginPageData({
    role: session?.user?.role ?? null,
    status: account?.status ?? null,
    lastUserCookie: (await cookies()).get(LAST_USER_COOKIE)?.value,
  });
});

export const loadSignup = createServerFn({ method: "GET" }).handler(async () => {
  publicAccess("the sign-up screen; it says only whether Google sign-in is on");
  return { googleEnabled: googleSignInEnabled() };
});

export const checkSetPassword = createServerFn({ method: "GET" }).handler(async () => {
  publicAccess("the page redirects anyone without a session, or with a password already, and returns nothing else");
  const session = await getSession();
  const account = session?.user ? await accountOf(session.user.id) : null;
  return setPasswordPageData({ role: session?.user?.role ?? null, passwordSet: account?.passwordSet ?? null });
});

export const loadNoAccess = createServerFn({ method: "GET" }).handler(async () => {
  publicAccess("a visitor without a session is sent to sign in; it names only the session's own email");
  return noAccessPageData(await getSession());
});
