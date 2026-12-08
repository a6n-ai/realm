import { createServerFn } from "@tanstack/react-start";
import { notFound } from "next/navigation";
import { z } from "zod";
import { customerAddresses, customerHeaderData, customerHiddenTabs, customerOverviewData, customerProfile } from "@/lib/customers/customer-record.page-data";
import { customerActivity, customerOrdersData, customerPaymentCards, customerPaymentTable, customerReferrals, customerWalletCards, customerWalletRows } from "@/lib/customers/customer-tabs.page-data";
import { renewalCustomerPageData } from "@/lib/renewals/renewals.page-data";
import { guard } from "./guarded";

const publicId = (raw: unknown) => z.string().parse(raw);
// The URL's query, as plain strings (see src/search.ts).
const tab = (raw: unknown) => z.object({ id: z.string(), search: z.record(z.string(), z.string().optional()) }).parse(raw);

const found = async (id: string) => (await customerProfile(id)) ?? notFound();

export const loadCustomerFrame = createServerFn({ method: "GET" })
  .validator(publicId)
  .handler(async ({ data }) => {
    await guard({ customer: ["read"] });
    const profile = await found(data);
    const [header, hidden] = await Promise.all([customerHeaderData(profile), customerHiddenTabs()]);
    return { header, hidden };
  });

export const loadCustomerOverview = createServerFn({ method: "GET" })
  .validator(publicId)
  .handler(async ({ data }) => {
    await guard({ customer: ["read"] });
    return customerOverviewData(await found(data));
  });

export const loadCustomerAddressBook = createServerFn({ method: "GET" })
  .validator(publicId)
  .handler(async ({ data }) => {
    await guard({ customer: ["read"] });
    await found(data);
    return customerAddresses(data);
  });

export const loadCustomerRenewalsTab = createServerFn({ method: "GET" })
  .validator(publicId)
  .handler(async ({ data }) => {
    await guard({ customer: ["read"], order: ["read"] });
    await found(data);
    return renewalCustomerPageData(data);
  });

export const loadCustomerActivityTab = createServerFn({ method: "GET" })
  .validator(publicId)
  .handler(async ({ data }) => {
    await guard({ customer: ["read"] });
    return customerActivity(await found(data));
  });

export const loadCustomerReferralsTab = createServerFn({ method: "GET" })
  .validator(publicId)
  .handler(async ({ data }) => {
    await guard({ customer: ["read"] });
    return customerReferrals(await found(data));
  });

export const loadCustomerOrdersTab = createServerFn({ method: "GET" })
  .validator(tab)
  .handler(async ({ data }) => {
    await guard({ customer: ["read"], order: ["read"] });
    const profile = await found(data.id);
    const [orders, cards, table] = await Promise.all([customerOrdersData(profile, data.search), customerPaymentCards(profile), customerPaymentTable(profile, data.search)]);
    return { orders, cards, table };
  });

export const loadCustomerWalletTab = createServerFn({ method: "GET" })
  .validator(tab)
  .handler(async ({ data }) => {
    await guard({ customer: ["read"], wallet: ["read"] });
    const profile = await found(data.id);
    const [cards, ledger] = await Promise.all([customerWalletCards(profile), customerWalletRows(profile, data.search)]);
    return { cards, ledger };
  });
