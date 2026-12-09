import { googleSignInEnabled, maskEmail, parseLastUser } from "@foundry/auth";
import type { RoleValue } from "@foundry/commons";
import { landingPathFor } from "@/lib/auth/landing";

export type LoginVisit = { role: RoleValue | null; status: string | null; lastUserCookie: string | undefined };

/** The sign-in screen: where an active signed-in visitor goes instead, or what the form shows. A suspended or row-less
 * session stays on the form, because the dashboard gate sends it to /login?suspended=1 and a redirect back would loop. */
export function loginPageData({ role, status, lastUserCookie }: LoginVisit) {
  if (role && status === "active") return { redirectTo: landingPathFor(role) };
  const last = parseLastUser(lastUserCookie);
  return {
    form: {
      googleClientId: googleSignInEnabled() ? process.env.GOOGLE_CLIENT_ID! : null,
      lastUser: last ? { ...last, maskedEmail: maskEmail(last.email) } : null,
    },
  };
}
