import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { after } from "next/server";
import { z } from "zod";
import { orderDetailData } from "@/lib/orders/order-detail.page-data";
import { orderInquiryCardData } from "@/lib/orders/order-inquiry-card.page-data";
import { ordersPageData } from "@/lib/orders/orders-list.page-data";
import { expireUnpaidStripeOrders } from "@/lib/orders/unpaid-checkouts";
import { settleStaleOnView } from "@/lib/payments/payment-stripe";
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

export const loadOrder = createServerFn({ method: "GET" })
  .validator(z.object({ id: z.string(), week: z.string().optional(), free: z.string().optional() }))
  .handler(async ({ data }) => {
    await guard({ order: ["read"] });
    const result = await orderDetailData(data.id, data);
    if (!result) throw notFound();
    // Lazy status check on view (no cron): settle card payments the webhook may have missed.
    after(() => settleStaleOnView(result.payments));
    after(() => expireUnpaidStripeOrders({ orderId: result.orderId }));
    return { page: result.page, inquiry: await orderInquiryCardData(result.orderId) };
  });
