// The customers service as the app calls it: PG names and argument order, with the db, the signed-in staff member and their visible clients
// bound here. Every call checks the permission its PG caller held (customer, order, finance, wallet, inquiry) inside the facade, so a page
// that forgets the check still cannot read. Finance figures (lifetime paid, payments, spend) are dropped for a caller without finance:read.
import type { Condition } from "@foundry/commons/model/condition";
import type { PageRequest } from "@foundry/commons/util/pagination";
import type { SortState } from "@foundry/design-system/list-sort";
import { AuthError } from "@foundry/commons";
import { db } from "@/db/d1/client";
import { can, requirePermission } from "@/lib/auth/guards.d1";
import { getAuthD1 } from "@/lib/auth/index.d1";
import { sendCustomerInviteLink, createCustomerInviteUrl } from "@/lib/auth/invite-links.d1";
import { getSession } from "@/lib/auth/session.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { deliveryState } from "@/lib/relay/delivery-state.d1";
import * as c from "@/lib/services/customers.d1";
import { getAppSettingsD1, getDefaultCountrySettingD1 } from "@/lib/settings/settings.d1";
import { appOrigin } from "@/lib/runtime/env";

export { addressEventLabel, inquiryTimeline, STAFF_ACCOUNT_MESSAGE, type CustomerRow, type CustomerSortColumn, type CustomerDashboard, type CustomerDashboardOrder } from "@/lib/services/customers.d1";
type Unused = unknown;

// shortcut: Relay's own all-stream suppressions are not asked (no Relay RPC off the PG path); the engine's suppression table still applies. Revisit when Relay owns the invite mail.
const deps: c.CustomerDeps = {
  phoneCountry: async () => (await getDefaultCountrySettingD1(db)) ?? "CA",
  sendVerificationEmail: async (email, callbackURL) => void (await getAuthD1().api.sendVerificationEmail({ body: { email, callbackURL } })),
  sendInviteLink: sendCustomerInviteLink,
  inviteUrl: createCustomerInviteUrl,
  origin: appOrigin,
};

/** The signed-in staff member and the clients they may see, after the permission their PG caller held. */
async function staff(perm: Parameters<typeof requirePermission>[0]) {
  await requirePermission(perm);
  const session = await getSession();
  if (!session?.user) throw new AuthError("Sign in to continue");
  return { id: session.user.id, visible: await resolveSessionVisibleOrgIds(session) };
}

export const matchCustomerAccounts = (phone: string, email: string) => c.matchCustomerAccounts(db, phone, email);
export const provisionCustomerByEmail = (contact: { fullName: string; email: string }) => c.provisionCustomerByEmail(db, contact);

export async function createCustomer(contact: { fullName: string; phone: string; email: string }, _opts?: Unused) {
  const w = await staff({ customer: ["write"] });
  return c.createCustomer(db, deps, w.id, w.visible, contact);
}
/** Public checkout mails the customer their own set-password link, as the PG path did: it only ever mails the address given, and only while no password is set. */
export const sendAccountSetupEmail = (email: string) => c.sendAccountSetupEmail(db, deps, "all", email);
export async function sendCustomerInvite(email: string) {
  return c.sendCustomerInvite(db, deps, (await staff({ customer: ["write"] })).visible, email);
}
export async function customerInviteUrl(email: string) {
  return c.customerInviteUrl(db, deps, (await staff({ customer: ["write"] })).visible, email);
}
export async function countPendingInvites() {
  return c.countPendingInvites(db, deps, (await staff({ customer: ["read"] })).visible);
}
export async function invitePendingCustomers() {
  return c.invitePendingCustomers(db, deps, (await staff({ customer: ["manage"] })).visible);
}
export async function findExistingByContact(phone: string | null, email?: string | null) {
  return c.findExistingByContact(db, (await staff({ customer: ["read"] })).visible, phone, email);
}
export async function searchCustomers(query: string) {
  return c.searchCustomers(db, (await staff({ customer: ["read"] })).visible, query);
}
export async function listCustomersPage(
  condition: Condition | undefined,
  page: PageRequest,
  sort?: SortState<c.CustomerSortColumn>,
  customFilters?: Parameters<typeof c.listCustomersPage>[5],
  opts: { withPayments?: boolean } = {},
) {
  const w = await staff({ customer: ["read"] });
  const { timezone } = await getAppSettingsD1(db);
  const withPayments = !!opts.withPayments && (await can({ finance: ["read"] }));
  return c.listCustomersPage(db, w.visible, condition, page, sort, customFilters, { withPayments, timezone, relayState: (keys) => deliveryState(db, keys) });
}
/** A customer sees their own dashboard (support page); staff see one they may reach. */
export async function getCustomerDashboard(userId: string) {
  const session = await getSession();
  if (!session?.user) throw new AuthError("Sign in to continue");
  if (session.user.id !== userId) {
    const w = await staff({ customer: ["read"] });
    await c.getCustomerProfile(db, w.visible, userId);
  }
  return c.getCustomerDashboard(db, userId);
}
export async function upcomingAddressChanges(userId: string, fromIso: string) {
  return c.upcomingAddressChanges(db, (await staff({ customer: ["read"] })).visible, userId, fromIso);
}
export async function walletTimeline(userId: string) {
  return c.walletTimeline(db, (await staff({ wallet: ["read"] })).visible, userId);
}
export async function addressTimeline(userId: string) {
  return c.addressTimeline(db, (await staff({ customer: ["read"] })).visible, userId);
}
export async function planAddressTimeline(userId: string, orderRows: { id: string; publicId: string; deploymentId: string }[]) {
  return c.planAddressTimeline(db, (await staff({ order: ["read"] })).visible, userId, orderRows);
}
export async function getCustomerProfile(userId: string) {
  return c.getCustomerProfile(db, (await staff({ customer: ["read"] })).visible, userId);
}
export async function getCustomerOrders(userId: string, { withPayments }: { withPayments: boolean }) {
  const w = await staff({ order: ["read"] });
  return c.getCustomerOrders(db, w.visible, userId, { withPayments: withPayments && (await can({ finance: ["read"] })) });
}
export async function getCustomerPayments(userId: string) {
  return c.getCustomerPayments(db, (await staff({ finance: ["read"] })).visible, userId);
}
export async function getCustomerSpend(userId: string) {
  return c.getCustomerSpend(db, (await staff({ finance: ["read"] })).visible, userId);
}
export async function getCustomerInquiries(userId: string) {
  return c.getCustomerInquiries(db, (await staff({ inquiry: ["read"] })).visible, userId);
}
