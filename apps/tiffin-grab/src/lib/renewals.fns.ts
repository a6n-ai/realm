import { createServerFn } from "@tanstack/react-start";
import { notFound } from "next/navigation";
import { z } from "zod";
import { renewalCounts, renewalCustomerPageData, renewalPlanList, renewalsFrame, renewedCustomerList } from "@/lib/renewals/renewals.page-data";
import { guard } from "./guarded";

// The URL's query, as plain strings (see src/search.ts).
const query = (raw: unknown) => z.record(z.string(), z.string().optional()).parse(raw);

export const loadRenewals = createServerFn({ method: "GET" })
  .validator(query)
  .handler(async ({ data }) => {
    await guard({ order: ["read"] });
    const frame = await renewalsFrame(data);
    const { f, page, size } = frame;
    const [counts, plans, customers] = await Promise.all([
      renewalCounts(f),
      f.tab === "customers" ? null : renewalPlanList(f, page, size),
      f.tab === "customers" ? renewedCustomerList(f, page, size) : null,
    ]);
    return { frame, counts, plans, customers };
  });

export const loadRenewalCustomer = createServerFn({ method: "GET" })
  .validator((raw: unknown) => z.string().parse(raw))
  .handler(async ({ data }) => {
    await guard({ order: ["read"] });
    const page = await renewalCustomerPageData(data);
    if (!page) notFound();
    return page;
  });
