import { trackMeta } from "@foundry/meta-pixel/client";
import { gtagEvent } from "@foundry/google-analytics/client";
import { sendMetaClientEvent } from "@/lib/meta/actions";
import { pageSite } from "@/lib/meta/browser";

export function trackAddToCart(o: { planKey: string | null; mealKey: string | undefined; total: number | null; currency: string }): void {
  const contentIds = [o.planKey, o.mealKey].filter((x): x is string => !!x);
  const eventId = crypto.randomUUID();
  const params = {
    ...(contentIds.length ? { content_ids: contentIds, content_type: "product" } : {}),
    ...(o.total != null ? { value: o.total, currency: o.currency } : {}),
    num_items: 1,
  };
  trackMeta("AddToCart", params, eventId);
  void sendMetaClientEvent({
    eventName: "AddToCart",
    eventId,
    eventSourceUrl: window.location.href,
    site: pageSite(),
    customData: params,
  });
  gtagEvent("add_to_cart", {
    ...(o.total != null ? { value: o.total, currency: o.currency } : {}),
    items: contentIds.length
      ? contentIds.map((id) => ({ item_id: id, quantity: 1 }))
      : undefined,
  });
}
