import { createServerFn } from "@tanstack/react-start";
import type { RoleValue } from "@foundry/commons";
import { notFound } from "next/navigation";
import { z } from "zod";
import { accountPageData } from "@/lib/account/account.page-data";
import { referPageData } from "@/lib/account/refer.page-data";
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
