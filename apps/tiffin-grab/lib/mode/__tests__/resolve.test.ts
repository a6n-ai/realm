import { describe, expect, it } from "vitest";
import type { PlanType } from "@/db/schema/enums";
import { resolveMode } from "../resolve";

const jar = (mode?: string) => ({ get: (n: string) => (n === "tg_mode" && mode ? { value: mode } : undefined) });
const APP = "app.tiffingrab.ca";
const HEALTH = "health.tiffingrab.ca";

describe("resolveMode", () => {
  it("/me/renew does not follow a cookie the customer has no order for", () => {
    expect(resolveMode(APP, jar("healthy"), ["tiffin"], "/me/renew")).toBe("tiffin");
  });
  it("the host decides with no cookie", () => {
    expect(resolveMode(HEALTH, jar(), null, "/subscribe")).toBe("healthy");
    expect(resolveMode(APP, jar(), null, "/subscribe")).toBe("tiffin");
  });

  it.each(["/subscribe", "/checkout", "/checkout/abc"])("the cookie always wins on %s", (route) => {
    expect(resolveMode(APP, jar("healthy"), null, route)).toBe("healthy");
    expect(resolveMode(HEALTH, jar("tiffin"), [], route)).toBe("tiffin");
  });

  it("ignores a cookie outside PLAN_TYPES", () => {
    expect(resolveMode(HEALTH, jar("jain"), null, "/subscribe")).toBe("healthy");
  });

  it("on /me the cookie holds while the customer has an order in that category", () => {
    expect(resolveMode(APP, jar("healthy"), ["tiffin", "healthy"], "/me")).toBe("healthy");
    expect(resolveMode(APP, jar("healthy"), ["healthy"], "/me/menu")).toBe("healthy");
  });

  it("on /me a stale cookie falls back to the host when the customer has orders in both or neither", () => {
    expect(resolveMode(APP, jar("healthy"), [], "/me")).toBe("tiffin");
    expect(resolveMode(HEALTH, jar("tiffin"), ["healthy"], "/me")).toBe("healthy");
  });

  it("on /me a customer with only the other template's orders sees those, not an empty page", () => {
    const only = (t: PlanType) => [t, t];
    expect(resolveMode(APP, jar(), only("healthy"), "/me")).toBe("healthy");
    expect(resolveMode(APP, jar("healthy"), only("tiffin"), "/me")).toBe("tiffin");
    expect(resolveMode(HEALTH, jar(), only("tiffin"), "/me")).toBe("tiffin");
  });

  it("pins /me/deliveries", () => {
    expect(resolveMode(APP, jar("healthy"), ["tiffin", "healthy"], "/me/deliveries")).toBe("healthy");
  });

  it("/me/renew follows the cookie when its template has an open plan", () => {
    expect(resolveMode(APP, jar("healthy"), ["tiffin"], "/me/renew", ["tiffin", "healthy"])).toBe("healthy");
    expect(resolveMode(APP, jar("healthy"), ["tiffin"], "/me/renew/x", ["tiffin", "healthy"])).toBe("healthy");
  });

  it("/me/renew keeps the Indian renew for a healthy cookie while Health has no open plan", () => {
    expect(resolveMode(APP, jar("healthy"), ["tiffin"], "/me/renew", ["tiffin"])).toBe("tiffin");
    expect(resolveMode(APP, jar("healthy"), ["tiffin"], "/me/renew", [])).toBe("tiffin");
  });

  it("the open list changes nothing on other /me pages", () => {
    expect(resolveMode(APP, jar("healthy"), ["tiffin"], "/me/deliveries", ["tiffin", "healthy"])).toBe("tiffin");
    expect(resolveMode(APP, jar("healthy"), ["tiffin"], "/me", ["tiffin", "healthy"])).toBe("tiffin");
  });
});
