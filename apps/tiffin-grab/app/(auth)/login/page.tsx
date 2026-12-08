import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { isLocked } from "@/lib/auth/lock";
import { LAST_USER_COOKIE } from "@foundry/auth";
import { LoginView } from "@/components/auth/login-view";
import type { Metadata } from "next";
import { pageMeta } from "@/lib/landing/meta";
import { loginPageData } from "@/lib/auth/login.page-data";
import { LOGIN_PAGE } from "@/lib/auth/login-meta";

export const metadata: Metadata = pageMeta(LOGIN_PAGE.title, LOGIN_PAGE.description, LOGIN_PAGE.path);

// Reads session from the DB — must not be statically prerendered at build
// time (no DB in the build container).
export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const session = await getSession();
  const data = loginPageData({
    role: session?.user?.role ?? null,
    locked: Boolean(session?.user) && (await isLocked()),
    lastUserCookie: (await cookies()).get(LAST_USER_COOKIE)?.value,
  });
  if ("redirectTo" in data) redirect(data.redirectTo!);
  return <LoginView {...data.form} />;
}
