import { db } from "@/db/d1/client";
import { accountPageDataD1 } from "@/lib/account/account.page-data.d1";
import { referPageDataD1 } from "@/lib/account/refer.page-data.d1";
import { loadCustomerDeliveriesD1 } from "@/lib/deliveries/view/customer-plan.service.d1";
import { menuPageDataD1 } from "@/lib/menu/menu.page-data.d1";
import { currentModeD1 } from "@/lib/mode/current-mode.d1";
import { expireUnpaidStripeOrders as expireUnpaidD1 } from "@/lib/orders/unpaid-checkouts.d1";
import { payPageDataD1 } from "@/lib/payments/pay.page-data.d1";
import { stripeRuntime } from "@/lib/payments/stripe.d1";
import { renewPageDataD1 } from "@/lib/renewals/renew.page-data.d1";
import { loadSupportHoursViewD1 } from "@/lib/support/support-hours.page-data.d1";
import { supportListDataD1, supportOrderOptionsD1, supportThreadDataD1 } from "@/lib/support/support.page-data.d1";
import { accountWhatsApp } from "@/lib/whatsapp-service/customer.d1";
import { resolveRequestOrg } from "@/lib/tenant/resolve-request-org";
import { walletPageDataD1 } from "@/lib/wallet/wallet.page-data.d1";
import { bindDb } from "./bind-db";
import { createOrderOutside } from "./create-order.d1";
import { outside } from "./orders.d1";

/** The customer app's page-data with the Postgres names and arguments, bound to the Worker's D1 database. Ids are D1 text ids. */

export const accountPageData = async (...a: [Parameters<typeof accountPageDataD1>[1], Parameters<typeof accountPageDataD1>[2], Parameters<typeof accountPageDataD1>[3]]) =>
  accountPageDataD1(db, ...a, await resolveRequestOrg());
export const referPageData = bindDb(referPageDataD1);
export const payPageData = bindDb(payPageDataD1);
export const menuPageData = bindDb(menuPageDataD1);
export const walletPageData = bindDb(walletPageDataD1);
export const loadSupportHoursView = bindDb(loadSupportHoursViewD1);
export const supportListData = bindDb(supportListDataD1);
export const supportOrderOptions = supportOrderOptionsD1;
export const supportThreadData = bindDb(supportThreadDataD1);
export const currentMode = bindDb(currentModeD1);
export const myWhatsApp = (userId: string) => accountWhatsApp(db, userId, () => currentMode(userId));
export const renewPageData = (...a: Parameters<ReturnType<typeof renewPageDataD1>>) => renewPageDataD1(db)(...a);

export const loadCustomerDeliveries = async (...a: [Parameters<typeof loadCustomerDeliveriesD1>[2], Parameters<typeof loadCustomerDeliveriesD1>[3], Parameters<typeof loadCustomerDeliveriesD1>[4]?, Parameters<typeof loadCustomerDeliveriesD1>[5]?]) =>
  loadCustomerDeliveriesD1(db, { orders: outside(), orgId: await resolveRequestOrg(), stripeRuntimeUp: async () => Boolean(await stripeRuntime()) }, ...a);

export const expireUnpaidStripeOrders = (scope: { userId?: string; orderId?: string }, now?: number) => expireUnpaidD1(db, createOrderOutside().unpaid, scope, now);
