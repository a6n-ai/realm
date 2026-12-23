// What the app's API routes need, with the PG names and arguments: the global db, the signed-in viewer and the seams each D1 service leaves outside the database.
import { db } from "@/db/d1/client";
import { eq } from "drizzle-orm";
import * as s from "@/db/d1/schema";
import { can } from "@/lib/auth/guards.d1";
import { getSession } from "@/lib/auth/session.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { loadReceipt as loadReceiptD1 } from "@/lib/billing/receipt.d1";
import { giveHistoryCsv as giveHistoryCsvD1 } from "@/lib/customer-groups/customer-groups.service.d1";
import { recordAuditD1 } from "@/lib/identity/audit.d1";
import { refreshCampaignResults as refreshD1 } from "@/lib/notifications/campaign-results.d1";
import * as templates from "@/lib/notifications/notification-template.service.d1";
import { applyUnsubscribe as applyUnsubscribeD1 } from "@/lib/notifications/apply-unsubscribe.d1";
import { signalOutbox } from "@/lib/notifications/outbox-signal";
import { activeCoinRateD1 } from "@/lib/referrals/offer.d1";
import { resolveAudiencePage as audiencePageD1 } from "@/lib/relay/audience.d1";
import { listRenewalsForExport as listRenewalsD1, listRenewedCustomersForExport as listRenewedD1 } from "@/lib/renewals/renewals.service.d1";
import { isStaffRole } from "@/lib/roles";
import { currentUserId } from "@/lib/services/session-user.d1";
import { unsubscribeSecret } from "@/lib/runtime/env";
import { sees } from "@/lib/tenant/org-scope.d1";
import { visible } from "@/lib/wire/viewer.d1";

type OrderOwnership = { userId: string | null; organizationId: string | null };
type SessionLike = { user: { id: string; role?: string | null; platformRole?: string | null } };

export const ownsOrder = async (order: OrderOwnership) => order.userId != null && order.userId === (await currentUserId());
/** Staff may open an order only inside their own organizations; an unscoped order is "all"-only. */
export async function staffSeesOrder(session: SessionLike, order: OrderOwnership): Promise<boolean> {
  if (!isStaffRole(session.user.role) || !(await can({ order: ["read"] }))) return false;
  const v = await resolveSessionVisibleOrgIds(session as never);
  return v === "all" || (order.organizationId != null && sees(v, order.organizationId));
}
export async function loadOrderOwnership(orderId: string): Promise<OrderOwnership | undefined> {
  const [row] = await db.select({ userId: s.orders.userId, organizationId: s.orders.organizationId }).from(s.orders).where(eq(s.orders.id, orderId)).limit(1);
  return row;
}

/** The receipt as its viewer may see it: the order must be in one of their clients (a signed link opens it with no session, so it sees all). */
export const loadReceipt = async (orderId: string, opts: { signed?: boolean } = {}) =>
  loadReceiptD1(db, orderId, { visible: opts.signed ? "all" : await visible() });

export const refreshCampaignResults = (id: string) => refreshD1(db, id);
export const listTemplates = () => templates.listTemplates(db);
export const saveTemplateEmail = (input: Parameters<typeof templates.saveTemplateEmail>[1]) => templates.saveTemplateEmail(db, input);
export const upsertTemplate = (input: Parameters<typeof templates.upsertTemplate>[1]) => templates.upsertTemplate(db, input);
export type { UpsertInput } from "@/lib/notifications/notification-template.service.d1";

export const resolveAudiencePage = (...a: Parameters<typeof audiencePageD1> extends [unknown, ...infer R] ? R : never) => audiencePageD1(db, ...a);
export const listRenewalsForExport = (...a: Parameters<typeof listRenewalsD1> extends [unknown, ...infer R] ? R : never) => listRenewalsD1(db, ...a);
export const listRenewedCustomersForExport = (...a: Parameters<typeof listRenewedD1> extends [unknown, ...infer R] ? R : never) => listRenewedD1(db, ...a);
export const giveHistoryCsv = (...a: Parameters<typeof giveHistoryCsvD1> extends [unknown, ...infer R] ? R : never) => giveHistoryCsvD1(db, ...a);
export const activeCoinRate = (currency: string) => activeCoinRateD1(db, currency);

export const applyUnsubscribe = (url: URL, source: "link" | "one-click") =>
  applyUnsubscribeD1(db, url, source, { secret: unsubscribeSecret() ?? null, signal: signalOutbox, audit: (e) => recordAuditD1(db, { ...e, createdBy: null }) });
