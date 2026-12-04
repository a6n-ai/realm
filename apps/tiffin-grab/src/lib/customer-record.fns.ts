import { createServerFn } from "@tanstack/react-start";
import { notFound } from "next/navigation";
import { z } from "zod";
import { customerAddresses, customerHeaderData, customerHiddenTabs, customerOverviewData, customerProfile } from "@/lib/customers/customer-record.page-data";
import { renewalCustomerPageData } from "@/lib/renewals/renewals.page-data";
import { guard } from "./guarded";

const publicId = (raw: unknown) => z.string().parse(raw);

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
