"use server";
import { getAuthD1 } from "@/lib/auth/index.d1";
import { acceptInvitationOrSignOut } from "@/lib/auth/accept-invitation.d1";
import { headers } from "@/lib/web/headers";

// headers() throws outside a live request (unit tests); better-auth accepts undefined headers.
async function requestHeaders(): Promise<HeadersInit> {
  try {
    return await headers();
  } catch {
    return new Headers();
  }
}

export type AcceptInvitationResult = { ok: true } | { ok: false; error: string };

export async function acceptInvitationAction(input: {
  invitationId: string;
  email: string;
  otp: string;
}): Promise<AcceptInvitationResult> {
  const h = await requestHeaders();
  // nextCookies() sets the session cookie by writing to Next's cookies() jar,
  // not by mutating `h` — so acceptInvitation must run with a Headers object
  // that actually carries the Set-Cookie from sign-in, not the pre-signin `h`.
  const signInResult = await getAuthD1().api.signInEmailOTP({
    body: { email: input.email, otp: input.otp },
    headers: h,
    returnHeaders: true,
  });
  const sessionHeaders = new Headers(h);
  const cookiePairs = signInResult.headers.getSetCookie().map((cookie) => cookie.split(";")[0]);
  if (cookiePairs.length > 0) sessionHeaders.set("cookie", cookiePairs.join("; "));
  // The OTP is consumed by now, so a bad/expired invitation must not reuse the
  // "Invalid or expired code" copy: retrying the code can't help.
  if (!(await acceptInvitationOrSignOut(input.invitationId, sessionHeaders))) {
    return { ok: false, error: "This invitation is no longer valid. Contact your admin for a new one." };
  }
  return { ok: true };
}
