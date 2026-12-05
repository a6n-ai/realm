import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { customerListData, customersFrame, customerStats, newCustomerData, pendingInvites } from "@/lib/customers/customers-list.page-data";
import { guard } from "./guarded";

// The URL's query, as plain strings (see src/search.ts).
const query = (raw: unknown) => z.record(z.string(), z.string().optional()).parse(raw);

export const loadCustomersList = createServerFn({ method: "GET" })
  .validator(query)
  .handler(async ({ data }) => {
    await guard({ customer: ["read"] });
    const frame = await customersFrame(data);
    const [stats, list, newCustomer] = await Promise.all([customerStats(data), customerListData(data, frame.canFinance), newCustomerData()]);
    // Streamed: Relay is asked for the suppressed addresses.
    return { frame, stats, list, newCustomer, invites: frame.tab === "all" ? pendingInvites() : null };
  });
