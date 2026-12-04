import { createServerFn } from "@tanstack/react-start";
import { after } from "next/server";
import { z } from "zod";
import { ordersPageData } from "@/lib/orders/orders-list.page-data";
import { expireUnpaidStripeOrders } from "@/lib/orders/unpaid-checkouts";
import { guard } from "./guarded";

// The URL's query, as plain strings (see src/search.ts).
const query = (raw: unknown) => z.record(z.string(), z.string().optional()).parse(raw);

export const loadOrders = createServerFn({ method: "GET" })
  .validator(query)
  .handler(async ({ data }) => {
    await guard({ order: ["read"] });
    after(() => expireUnpaidStripeOrders({}));
    return ordersPageData(data);
  });
