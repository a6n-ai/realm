import { describe, expect, it } from "vitest";
import { apexServes, appServes } from "@/lib/routing/apex";
import { SUPPORT_E164 } from "@/lib/brand";
import { GET, WHATSAPP_GREETING } from "../route";

describe("/wa", () => {
  it("redirects to the WhatsApp chat with the greeting filled in", () => {
    const res = GET();
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(`https://wa.me/${SUPPORT_E164}?text=${encodeURIComponent(WHATSAPP_GREETING)}`);
  });
  it("is answered on tiffingrab.ca itself, not sent to the app host", () => {
    expect(apexServes("/wa")).toBe(true);
    expect(appServes("/wa")).toBe(false);
  });
});
