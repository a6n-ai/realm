import { normalizeCode } from "@foundry/shortlinks/code";
import type { CrmDb } from "../../db/client";
import { attachReferral } from "./service";

export const REF_COOKIE = "gk_ref";

/** The rule the session cookie has (lib/auth): one cookie for the public and app hosts, none to share on a bare hostname. */
export function refScope(publicUrl: string) {
  const { hostname, protocol } = new URL(publicUrl);
  return { path: "/", secure: protocol === "https:", domain: hostname.includes(".") ? hostname : undefined };
}

/** What `/r/<code>` answers. A bad code sets nothing. */
export function referralRedirect(raw: string, publicUrl: string): Response {
  const code = normalizeCode(raw);
  if (!code) return new Response(null, { status: 302, headers: { location: "/refer" } });
  const { secure, domain } = refScope(publicUrl);
  const cookie = `${REF_COOKIE}=${code}; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}${domain ? `; Domain=${domain}` : ""}`;
  return new Response(null, { status: 302, headers: { location: `/refer/${code}`, "set-cookie": cookie } });
}

/** True once the code has been dealt with, linked or refused. A failure keeps it for next time and never stops sign-in. */
export async function claimReferral(db: CrmDb, org: string, customerId: string, code: string): Promise<boolean> {
  try {
    await attachReferral(db, org, customerId, code);
    return true;
  } catch (e) {
    console.error("referral attach failed", e);
    return false;
  }
}
