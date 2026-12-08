import { describe, expect, it, vi } from "vitest";

vi.mock("@/db/client", () => ({ db: {} }));
vi.mock("@/lib/email/provider", () => ({ getEmailProvider: vi.fn(), getMarketingEmailProvider: vi.fn() }));
vi.mock("@relay/engine", () => ({ buildHandlers: vi.fn() }));
vi.mock("../campaign-config", () => ({ campaignConfig: vi.fn() }));
vi.mock("../tables", () => ({ notificationTables: {}, usersRef: {} }));
vi.mock("../broadcast", () => ({ broadcast: vi.fn() }));
vi.mock("../email-provider-for", () => ({ emailProviderFor: vi.fn() }));

import { emailChannelProvider, senderFor } from "../handlers";
import { orderBrand } from "../events";

const send = vi.fn(async () => ({ providerMessageId: "x" }));
const msg = { to: { email: "a@b.test" }, subject: "s", html: "<p/>", text: "t" };

describe("emailChannelProvider sender", () => {
  it("sends everything else from the TiffinGrab sender", async () => {
    send.mockClear();
    await emailChannelProvider(() => ({ send }) as never).send(msg as never);
    expect((send.mock.calls[0] as unknown as [{ from: { name: string } }])[0].from.name).toBe("TiffinGrab");
  });
});

describe("senderFor", () => {
  const health = { email: "noreply@health.tiffingrab.ca", name: "HealthGrab" };
  const event = (brand: unknown) => ({ kind: "event", row: { payload: { brand } } }) as never;
  const campaign = (brand: unknown) => ({ kind: "campaign", campaign: { brand } }) as never;
  it("maps a known brand on an event or a campaign to that sender", () => {
    process.env.NOTIFY_FROM_EMAIL_HEALTH = health.email;
    expect(senderFor(event("healthgrab"))).toEqual(health);
    expect(senderFor(campaign("healthgrab"))).toEqual({ ...health, name: "HealthGrab by TiffinGrab" });
    expect(senderFor(event("tiffingrab"))?.name).toBe("TiffinGrab");
  });
  it("keeps a TiffinGrab campaign off the order mail address", () => {
    expect(senderFor(campaign("tiffingrab"))).toBeUndefined();
  });
  it("leaves junk, null and missing brands on the default sender", () => {
    for (const b of ["evil", "", null, undefined, 7]) {
      expect(senderFor(event(b))).toBeUndefined();
      expect(senderFor(campaign(b))).toBeUndefined();
    }
  });
});

describe("orderBrand", () => {
  it("healthy plans are healthgrab, tiffin plans tiffingrab", () => {
    expect(orderBrand("healthy")).toEqual({ brand: "healthgrab" });
    expect(orderBrand("tiffin")).toEqual({ brand: "tiffingrab" });
  });
});
