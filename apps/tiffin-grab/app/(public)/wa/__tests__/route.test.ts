import { beforeEach, describe, expect, it, vi } from "vitest";
import { whatsappHref } from "@foundry/whatsapp";
import { apexServes, appServes } from "@/lib/routing/apex";

const resolve = vi.hoisted(() => vi.fn());
vi.mock("@/lib/services/whatsapp/config", () => ({
  resolveWhatsApp: resolve,
  whatsappDefaults: (site: string) => ({ e164: "16472449813", greeting: site === "healthgrab" ? "Hi HealthGrab!" : "Hi TiffinGrab!" }),
}));

import { GET } from "../route";

const req = (host: string) => new Request(`https://${host}/wa`, { headers: { host } });

describe("/wa", () => {
  beforeEach(() => resolve.mockReset());

  it("redirects to the chat the site's settings resolve to, with the host picking the site", async () => {
    resolve.mockImplementation(async (site: string) => ({ href: `https://wa.me/1?text=${site}`, showButton: false }));
    const res = await GET(req("tiffingrab.ca"));
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("https://wa.me/1?text=tiffingrab");
    expect((await GET(req("health.tiffingrab.ca"))).headers.get("location")).toBe("https://wa.me/1?text=healthgrab");
  });

  it("still redirects, to the site's defaults, when the settings cannot be read", async () => {
    resolve.mockRejectedValue(new Error("db down"));
    const res = await GET(req("health.tiffingrab.ca"));
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(whatsappHref("16472449813", "Hi HealthGrab!"));
  });

  it("is answered on tiffingrab.ca itself, not sent to the app host", () => {
    expect(apexServes("/wa")).toBe(true);
    expect(appServes("/wa")).toBe(false);
  });
});
