import { createServerFn } from "@tanstack/react-start";
import type { RoleValue } from "@foundry/commons";
import { notFound } from "@/lib/web/navigation";
import { after } from "@/lib/web/server";
import { z } from "zod";
import { accountPageData } from "@/lib/account/account.page-data";
import { referPageData } from "@/lib/account/refer.page-data";
import { payPageData } from "@/lib/payments/pay.page-data";
import { readUserRow } from "@/lib/account/current-user";
import { loadCustomerDeliveries } from "@/lib/deliveries/view/customer-plan.service";
import { menuPageData } from "@/lib/menu/menu.page-data";
import { renewPageData } from "@/lib/renewals/renew.page-data";
import { resolveRequestOrg } from "@/lib/tenant/resolve-request-org";
import { currentMode } from "@/lib/mode/current-mode";
import { expireUnpaidStripeOrders } from "@/lib/orders/unpaid-checkouts";
import { walletPageData } from "@/lib/wallet/wallet.page-data";
import { loadSupportHoursView } from "@/lib/support/support-hours.page-data";
import { supportListData, supportOrderOptions, supportThreadData } from "@/lib/support/support.page-data";
import { customerSession } from "./guarded";

// Every read below is scoped by the session user. Nothing in the input names a customer.

export const loadAccountPage = createServerFn({ method: "GET" })
  .validator((search: { section?: unknown }) => ({ section: typeof search.section === "string" ? search.section : undefined }))
  .handler(async ({ data }) => {
    const { session, user } = await customerSession();
    return accountPageData(user, session.user.role as RoleValue, data.section);
  });

export const loadReferPage = createServerFn({ method: "GET" }).handler(async () => {
  const { user } = await customerSession();
  return referPageData(user.id);
});

const ticketLink = (search: { orderId?: unknown; date?: unknown }) => z.object({ orderId: z.string().optional(), date: z.string().optional() }).parse(search);

export const loadSupport = createServerFn({ method: "GET" })
  .validator(ticketLink)
  .handler(async ({ data }) => {
    const { session, user } = await customerSession();
    const [list, options, hours] = await Promise.all([supportListData(user.id), supportOrderOptions(session.user.id, data), loadSupportHoursView()]);
    return { ...list, options, hours };
  });

export const loadNewTicket = createServerFn({ method: "GET" })
  .validator(ticketLink)
  .handler(async ({ data }) => {
    const { session } = await customerSession();
    const [options, hours] = await Promise.all([supportOrderOptions(session.user.id, data), loadSupportHoursView()]);
    return { options, hours };
  });

export const loadTicket = createServerFn({ method: "GET" })
  .validator((raw: unknown) => z.string().parse(raw))
  .handler(async ({ data }) => {
    await customerSession();
    return (await supportThreadData(data)) ?? notFound();
  });

export const loadWallet = createServerFn({ method: "GET" })
  .validator((search: unknown) => z.record(z.string(), z.string().optional()).parse(search))
  .handler(async ({ data }) => {
    const { user } = await customerSession();
    const page = await walletPageData(user.id, data);
    if (page.settle) after(page.settle);
    return page.data;
  });

export const loadPay = createServerFn({ method: "GET" })
  .validator((raw: unknown) => z.object({ id: z.string(), isReturn: z.boolean() }).parse(raw))
  .handler(async ({ data }) => {
    const { session } = await customerSession();
    return (await payPageData(session.user.id, data.id, data.isReturn)) ?? notFound();
  });

export const loadDeliveries = createServerFn({ method: "GET" })
  .validator((search: unknown) => z.record(z.string(), z.string().optional()).parse(search))
  .handler(async ({ data }) => {
    const { session, user } = await customerSession();
    after(() => expireUnpaidStripeOrders({ userId: user.id }));
    const row = await readUserRow(session.user.id);
    return loadCustomerDeliveries(user.id, data, row.name ?? null, await currentMode(user.id));
  });

export const loadMenu = createServerFn({ method: "GET" })
  .validator((raw: unknown) => z.object({ week: z.string().optional() }).parse(raw))
  .handler(async ({ data }) => {
    const { user } = await customerSession();
    return menuPageData(user.id, data.week, await currentMode(user.id));
  });

export const loadRenew = createServerFn({ method: "GET" })
  .validator((search: unknown) => z.record(z.string(), z.string().optional()).parse(search))
  .handler(async ({ data }) => {
    const { user } = await customerSession();
    return renewPageData(user.id, await resolveRequestOrg(), data);
  });
