"use client";

import Link from "@/lib/web/link";
import { usePublicSession } from "@/lib/auth/public-session";

const REFER_TAB = "/me/refer";

/** One label signed in or out, so the swap after the session loads doesn't shift layout. */
export function ReferCta() {
  const { data: session } = usePublicSession();
  const signedIn = !!session?.user;
  return (
    <Link prefetch={false} href={signedIn ? REFER_TAB : `/login?callbackUrl=${encodeURIComponent(REFER_TAB)}`} className="lp-cta tg-refer__cta">
      Get my link
    </Link>
  );
}
