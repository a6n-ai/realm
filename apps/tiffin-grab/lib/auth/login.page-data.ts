import { googleSignInEnabled, maskEmail, parseLastUser } from "@foundry/auth";
import type { RoleValue } from "@foundry/commons";
import { roleLanding } from "@/lib/auth/landing";
import { googleClientId } from "@/lib/runtime/env";

export type LoginVisit = { role: RoleValue | null; locked: boolean; lastUserCookie: string | undefined };

/** The sign-in screen: where a signed-in visitor goes instead, or what the form shows. A locked session stays to enter its PIN. */
export function loginPageData({ role, locked, lastUserCookie }: LoginVisit) {
  if (role && !locked) return { redirectTo: roleLanding(role) };
  // A lock cookie is only ever set for a user who has a PIN (LockButton guards it), so no extra read is needed.
  const last = locked ? null : parseLastUser(lastUserCookie);
  return {
    form: {
      canUsePin: locked,
      googleClientId: googleSignInEnabled() ? googleClientId() : null,
      lastUser: last ? { ...last, maskedEmail: maskEmail(last.email) } : null,
    },
  };
}
