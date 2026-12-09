import { headers } from "@/lib/web/headers";
import { rethrowNextInternal } from "@foundry/auth/next-bailout";

// The organization id the front door resolved from the URL's client-code segment. Null on /dashboard, /api, /me and
// auth pages (staff carry org context via `member` rows).
// The front door strips any client-sent x-realm-org-id, so a caller cannot spoof it.
export async function resolveRequestOrg(): Promise<string | null> {
  // headers() throws with no request scope (script, unit test, cron): that is "no org", not an error.
  try {
    const h = await headers();
    return h.get("x-realm-org-id");
  } catch (err) {
    rethrowNextInternal(err);
    return null;
  }
}
