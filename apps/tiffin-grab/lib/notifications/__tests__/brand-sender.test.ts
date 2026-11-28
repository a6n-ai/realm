import { describe, expect, it, vi } from "vitest";

vi.mock("@/db/client", () => ({ db: {} }));
vi.mock("@/lib/email/provider", () => ({ getEmailProvider: vi.fn(), getMarketingEmailProvider: vi.fn() }));
vi.mock("@relay/engine", () => ({ buildHandlers: vi.fn() }));
vi.mock("../campaign-config", () => ({ campaignConfig: vi.fn() }));
vi.mock("../tables", () => ({ notificationTables: {}, usersRef: {} }));
vi.mock("../broadcast", () => ({ broadcast: vi.fn() }));
vi.mock("../email-provider-for", () => ({ emailProviderFor: vi.fn() }));

import { emailChannelProvider } from "../handlers";
import { orderBrand } from "../events";

const send = vi.fn(async () => ({ providerMessageId: "x" }));
const msg = { to: { email: "a@b.test" }, subject: "s", html: "<p/>", text: "t" };

describe("emailChannelProvider sender", () => {
  it("sends HealthGrab mail from the health sender", async () => {
    process.env.NOTIFY_FROM_EMAIL_HEALTH = "noreply@health.tiffingrab.ca";
    await emailChannelProvider(() => ({ send }) as never).send({ ...msg, brand: "healthgrab" } as never);
    expect((send.mock.calls[0] as unknown as [{ from: { email: string; name: string } }])[0].from).toEqual({ email: "noreply@health.tiffingrab.ca", name: "HealthGrab" });
  });
  it("sends everything else from the TiffinGrab sender", async () => {
    send.mockClear();
    await emailChannelProvider(() => ({ send }) as never).send(msg as never);
    expect((send.mock.calls[0] as unknown as [{ from: { name: string } }])[0].from.name).toBe("Tiffin Grab");
  });
});

describe("orderBrand", () => {
  it("healthy plans are healthgrab, tiffin plans tiffingrab", () => {
    expect(orderBrand("healthy")).toEqual({ brand: "healthgrab" });
    expect(orderBrand("tiffin")).toEqual({ brand: "tiffingrab" });
  });
});
