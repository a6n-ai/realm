import { beforeEach, describe, expect, it, vi } from "vitest";
import { apexServes, appServes } from "@/lib/routing/apex";

const resolve = vi.hoisted(() => vi.fn());
vi.mock("@/lib/services/whatsapp/config", () => ({
  resolveWhatsApp: resolve,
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

  it("sends visitors to the Contact page when the site has no number or the settings cannot be read", async () => {
    resolve.mockResolvedValue({ href: null, showButton: false });
    expect((await GET(req("health.tiffingrab.ca"))).headers.get("location")).toBe("/contact");
    resolve.mockRejectedValue(new Error("db down"));
    const res = await GET(req("tiffingrab.ca"));
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/contact");
  });

  it("is answered on tiffingrab.ca itself, not sent to the app host", () => {
    expect(apexServes("/wa")).toBe(true);
    expect(appServes("/wa")).toBe(false);
  });
});
