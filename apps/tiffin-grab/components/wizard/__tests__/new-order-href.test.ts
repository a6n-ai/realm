import { describe, expect, it } from "vitest";
import { newOrderHref } from "@/lib/wizard/selections";

describe("newOrderHref", () => {
  it("keeps the meal style of a /subscribe?style= link", () => {
    expect(newOrderHref({ style: "bowls" })).toBe("/me/renew?full=1&style=bowls");
    expect(newOrderHref(new URLSearchParams("p=veg&style=bowls"))).toBe("/me/renew?full=1&p=veg&style=bowls");
  });

  it("opens the full stepper, never Quick Renew", () => {
    expect(newOrderHref({})).toBe("/me/renew?full=1");
  });

  it("keeps a staff estimate link's picks", () => {
    expect(newOrderHref(new URLSearchParams("p=veg&w=4&other=x"))).toBe("/me/renew?full=1&p=veg&w=4");
  });
});
