import { beforeEach, describe, expect, it, vi } from "vitest";

const trackMeta = vi.hoisted(() => vi.fn());
const gtagEvent = vi.hoisted(() => vi.fn());
const sendMetaClientEvent = vi.hoisted(() => vi.fn());
vi.mock("@foundry/meta-pixel/client", () => ({ trackMeta }));
vi.mock("@foundry/google-analytics/client", () => ({ gtagEvent }));
vi.mock("@/lib/meta/actions", () => ({ sendMetaClientEvent }));
vi.mock("@/lib/meta/browser", () => ({ pageSite: () => "tiffin" }));

import { trackAddToCart } from "../track-add-to-cart";

describe("trackAddToCart", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("window", { location: { href: "https://x.test/subscribe" } });
  });

  it("sends the Meta and Google add-to-cart events", () => {
    trackAddToCart({ planKey: "fx", mealKey: "fx-meal", total: 100, currency: "CAD" });
    const params = { content_ids: ["fx", "fx-meal"], content_type: "product", value: 100, currency: "CAD", num_items: 1 };
    expect(trackMeta).toHaveBeenCalledWith("AddToCart", params, expect.stringMatching(/^[0-9a-f-]{36}$/));
    expect(sendMetaClientEvent).toHaveBeenCalledWith(expect.objectContaining({ eventName: "AddToCart", eventSourceUrl: "https://x.test/subscribe", site: "tiffin", customData: params }));
    expect(gtagEvent).toHaveBeenCalledWith("add_to_cart", { value: 100, currency: "CAD", items: [{ item_id: "fx", quantity: 1 }, { item_id: "fx-meal", quantity: 1 }] });
  });

  it("leaves out ids and value that are not known yet", () => {
    trackAddToCart({ planKey: null, mealKey: undefined, total: null, currency: "CAD" });
    expect(trackMeta).toHaveBeenCalledWith("AddToCart", { num_items: 1 }, expect.any(String));
    expect(gtagEvent).toHaveBeenCalledWith("add_to_cart", { items: undefined });
  });
});
