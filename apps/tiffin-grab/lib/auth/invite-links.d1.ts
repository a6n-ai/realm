// The only issuers of magic links on D1 (the public /sign-in/magic-link route is disabled in lib/auth/index.d1). Each link signs the invitee
// in on click; where it lands decides the rest of the setup. Same names as invite-links.ts.
import { getAuthD1 } from "@/lib/auth/index.d1";
import { headers } from "@/lib/web/headers";
import { linkCapture } from "./link-capture";
import type { InviteLinkMetadata, PaymentReminderVars } from "./security-events.d1";

async function issue(email: string, callbackURL: string, errorCallbackURL: string, metadata: InviteLinkMetadata) {
  await getAuthD1().api.signInMagicLink({ body: { email, callbackURL, errorCallbackURL, metadata }, headers: await headers() });
}
export function sendStaffInviteLink(input: { email: string; role: string; invitationId: string }) {
  return issue(input.email, `/accept-invitation/${input.invitationId}/complete`, `/accept-invitation/${input.invitationId}`, { kind: "staff_invite", role: input.role });
}
/** Staff who already joined but never set a password: sign in, then /set-password. */
export function sendStaffSetupLink(input: { email: string; role: string }) {
  return issue(input.email, "/set-password", "/login", { kind: "staff_invite", role: input.role });
}
/** Customer welcome: sign in straight to /me. Email code is their sign-in; no password needed. */
export function sendCustomerInviteLink(email: string) {
  return issue(email, "/me", "/login", { kind: "customer_invite" });
}
/** Same link as the welcome email, returned for staff to share instead of mailed. */
export async function createCustomerInviteUrl(email: string): Promise<string> {
  const box: { url?: string } = {};
  await linkCapture.run(box, () => issue(email, "/me", "/login", { kind: "customer_invite" }));
  if (!box.url) throw new Error("magic link was not issued");
  return box.url;
}
/** Staff-triggered payment reminder: signs the customer in and lands on the bill (or the card page). */
export function sendPaymentReminderLink(email: string, payment: PaymentReminderVars, callbackURL = "/me/wallet?tab=bills") {
  return issue(email, callbackURL, "/login", { kind: "payment_reminder", payment });
}
