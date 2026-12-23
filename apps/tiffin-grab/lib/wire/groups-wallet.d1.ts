import { db } from "@/db/d1/client";
import * as cg from "@/lib/customer-groups/customer-groups.service.d1";
import * as ref from "@/lib/referrals/referrals.service.d1";
import { awardCustomerBroadcast as broadcastD1, listOrderCities as listOrderCitiesD1, listPayoutCandidates, MAX_REVIEW_ROWS } from "@/lib/services/customer-payouts.service.d1";
import * as lists from "@/lib/customer-groups/group-lists.d1";
import { getMaxWalletBalance } from "@/lib/wallet/wallet-settings.d1";
import { getSession } from "@/lib/auth/session.d1";
import { loadAwardConfigsD1 } from "@/lib/settings/settings.d1";
import { visible } from "@/lib/wire/viewer.d1";
/** Customer groups, referrals and payout helpers with the same names and arguments as the Postgres services, bound to the signed-in staff member and the Worker's D1 database. */
export { MAX_REVIEW_ROWS };
export type { GroupActionRow } from "@/lib/customer-groups/customer-groups.service.d1";
export const groupStats = cg.groupStats;
export const customerGroupStats = (r: Parameters<typeof cg.customerGroupStats>[1], perms: { wallet: boolean }) => cg.customerGroupStats(db, r, perms);
export const listCustomerGroups = (page: Parameters<typeof cg.listCustomerGroups>[1]) => cg.listCustomerGroups(db, page);
export const findCustomerGroup = (id: string) => cg.findCustomerGroup(db, id);
export const listGroupActions = (groupId: string, perms: { wallet: boolean }) => cg.listGroupActions(db, groupId, perms);
export const giveCoinsStats = (r: Parameters<typeof cg.giveCoinsStats>[1]) => cg.giveCoinsStats(db, r);
export const giveHistoryRows = (f: Parameters<typeof cg.giveHistoryRows>[1]) => cg.giveHistoryRows(db, f);
export const giveFilterOptions = () => cg.giveFilterOptions(db);
export const listOrderCities = async () => listOrderCitiesD1(db, await visible());
export const listReferrals = async (opts: Parameters<typeof ref.listReferrals>[2]) => ref.listReferrals(db, await visible(), opts);
export const referralStats = async () => ref.referralStats(db, await visible());
/** Revenue and order dates per customer, from the same query as the payout review, limited to the clients the viewer can see. */
const payoutStats: NonNullable<cg.GroupEffects["payoutStats"]> = async (ids) => {
  const { rows } = await listPayoutCandidates(db, await visible(), { userIds: ids }, { limit: Math.max(ids.length, 1) });
  return new Map(rows.map((r) => [r.publicId, { revenue: r.revenue, firstOrderDate: r.firstOrderDate, lastTiffin: r.lastTiffin }]));
};
export const getCustomerGroup = async (id: string, perms: { wallet: boolean; finance: boolean }) => cg.getCustomerGroup(db, id, perms, await visible(), { payoutStats });
/** Staff add a code a customer forgot at checkout; pays both sides now if their first order is paid. The actor comes from the session. */
export const staffAttachReferral = async (customerId: string, rawCode: string, _actor?: unknown) =>
  ref.staffAttachReferral(db, { id: (await getSession())?.user.id ?? null, visible: await visible() }, customerId, rawCode, { config: async () => (await loadAwardConfigsD1(db)).referral });
export const recordCouponGroupAction = async (groupId: string, couponCode: string, actorId: string | null) => cg.recordCouponGroupAction(db, groupId, couponCode, actorId);
export const awardCustomerBroadcast = async (userIds: string[], coins: number, memo: string | undefined, actorId: string | null, fx: { requestId?: string } = {}) =>
  broadcastD1(db, await visible(), userIds, coins, memo, actorId, { ...fx, walletCap: () => getMaxWalletBalance(db) });

// Group writes: the Relay contact list is kept in step after a member change, and a grant honours the wallet ceiling.
const groupFx = (): cg.GroupEffects => ({
  syncList: async (groupId) => {
    try {
      await lists.syncGroupContactList(db, groupId);
      return undefined;
    } catch (e) {
      return `The group's contact list could not be refreshed: ${(e as Error).message}`;
    }
  },
  payoutStats,
  walletCap: () => getMaxWalletBalance(db),
});
export const searchCustomerGroups = (q: string) => cg.searchCustomerGroups(db, q);
export const createCustomerGroup = async (input: Parameters<typeof cg.createCustomerGroup>[1], actorId: string | null) => cg.createCustomerGroup(db, input, actorId, await visible(), groupFx());
export const addGroupMembers = async (groupId: string, userIds: string[]) => cg.addGroupMembers(db, groupId, userIds, await visible(), groupFx());
export const removeGroupMember = async (groupId: string, userId: string) => cg.removeGroupMember(db, groupId, userId, await visible(), groupFx());
export const giveGroupCoins = async (groupId: string, input: Parameters<typeof cg.giveGroupCoins>[2], actorId: string | null) => cg.giveGroupCoins(db, groupId, input, actorId, await visible(), groupFx());
export const getCoinsActionMembers = async (actionId: string) => cg.getCoinsActionMembers(db, actionId, await visible());
export const groupMembersCsv = async (groupId: string, perms: { finance: boolean }) => cg.groupMembersCsv(db, groupId, perms, await visible(), groupFx());
export const emailGroup = (groupId: string, actorId: string | null) => lists.emailGroup(db, groupId, actorId);
export const emailAwardedMembers = (actionId: string, actorId: string | null) => lists.emailAwardedMembers(db, actionId, actorId);
export const staleGroupsForCampaign = (campaignId: string) => lists.staleGroupsForCampaign(db, campaignId);
export const payoutCandidates = async (filters: Parameters<typeof listPayoutCandidates>[2]) => listPayoutCandidates(db, await visible(), filters);
export type { PayoutCandidate, PayoutCandidateFilters } from "@/lib/services/customer-payouts.service.d1";
export const findReferrerByCode = (raw: string) => ref.findReferrerByCode(db, raw);
