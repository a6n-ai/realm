import { describe, expect, it } from "vitest";
import { apexServes, appServes } from "@/lib/routing/apex";
import { GET } from "../route";

const req = (host: string) => new Request(`https://${host}/wa`, { headers: { host } });
const to = (href: string | null) => async () => ({ href, showButton: false });

describe("/wa", () => {
  it("redirects to the chat the site's settings resolve to, with the host picking the site", async () => {
    const resolve = async (site: string) => ({ href: `https://wa.me/1?text=${site}`, showButton: false });
    const res = await GET(req("tiffingrab.ca"), resolve);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("https://wa.me/1?text=tiffingrab");
    expect((await GET(req("health.tiffingrab.ca"), resolve)).headers.get("location")).toBe("https://wa.me/1?text=healthgrab");
  });

  it("sends visitors to the Contact page when the site has no number or the settings cannot be read", async () => {
    expect((await GET(req("health.tiffingrab.ca"), to(null))).headers.get("location")).toBe("/contact");
    const res = await GET(req("tiffingrab.ca"), async () => {
      throw new Error("settings unavailable");
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/contact");
  });

  it("is answered on tiffingrab.ca itself, not sent to the app host", () => {
    expect(apexServes("/wa")).toBe(true);
    expect(appServes("/wa")).toBe(false);
  });
});
