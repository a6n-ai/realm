import { Role } from "@foundry/commons";
import { getSession } from "@/lib/auth/session";
import { REF_COOKIE, REF_MAX_AGE, REF_RE } from "@/lib/friends/ref-cookie";

/**
 * Invite link. Only remembers the invite: a GET must never add a friend (any
 * site could embed this URL). The customer accepts on /me with a button.
 */
export async function GET(req: Request) {
  const ref = (new URL(req.url).searchParams.get("ref") ?? "").trim().toLowerCase();
  const session = await getSession();
  const signedIn = Boolean(session?.user);
  const res = new Response(null, { status: 307, headers: { location: new URL(signedIn ? "/me/friends" : "/signup", req.url).href } });
  if (REF_RE.test(ref) && (!signedIn || session?.user.role === Role.USER)) {
    const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
    res.headers.append("set-cookie", `${REF_COOKIE}=${encodeURIComponent(ref)}; Path=/; Max-Age=${REF_MAX_AGE}; HttpOnly; SameSite=Lax${secure}`);
  }
  return res;
}
