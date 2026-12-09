import type { RoleValue } from "@foundry/commons";
import { landingPathFor } from "@/lib/auth/landing";

export type SetPasswordVisit = { role: RoleValue | null; passwordSet: boolean | null };

/** `{}` means show the form; anyone without a session or account, or with a password already, goes elsewhere. */
export function setPasswordPageData({ role, passwordSet }: SetPasswordVisit): { redirectTo?: string } {
  if (!role || passwordSet === null) return { redirectTo: "/login" };
  if (passwordSet) return { redirectTo: landingPathFor(role) };
  return {};
}
