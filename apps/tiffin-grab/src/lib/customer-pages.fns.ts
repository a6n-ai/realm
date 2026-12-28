import { createServerFn } from "@tanstack/react-start";
import type { RoleValue } from "@foundry/commons";
import { notFound } from "@/lib/web/navigation";
import { after } from "@/lib/web/server";
import { z } from "zod";
import { readUserRow } from "@/lib/account/current-user.d1";
import { accountPageData, currentMode, expireUnpaidStripeOrders, loadCustomerDeliveries, loadSupportHoursView, menuPageData, myWhatsApp, payPageData, referPageData, renewPageData, supportListData, supportOrderOptions, supportThreadData, walletPageData } from "@/lib/wire/customer-pages.d1";
import { resolveRequestOrg } from "@/lib/tenant/resolve-request-org";
import { customerSession } from "./guarded";

// Every read below is scoped by the session user. Nothing in the input names a customer.

export const loadAccountPage = createServerFn({ method: "GET" })
  .validator((search: { section?: unknown }) => ({ section: typeof search.section === "string" ? search.section : undefined }))
  .handler(async ({ data }) => {
    const { session, user } = await customerSession();
    return accountPageData(user, session.user.role as RoleValue, data.section);
  });

/** What the account's WhatsApp card reads when the customer returns to the page. Null when it could not be read. */
export const loadMyWhatsApp = createServerFn({ method: "GET" }).handler(async () => {
  const { user } = await customerSession();
  return myWhatsApp(user.id);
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
