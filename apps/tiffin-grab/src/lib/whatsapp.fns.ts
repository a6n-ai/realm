import { createServerFn } from "@tanstack/react-start";
import { parseSite } from "@/lib/brand";
import { forSite, whatsappDefaults } from "@/lib/services/whatsapp/config";
import { guard } from "./guarded";

const site = (raw: unknown) => parseSite(typeof raw === "string" ? raw : undefined);

export const loadWhatsApp = createServerFn({ method: "GET" })
  .validator(site)
  .handler(async ({ data }) => {
    await guard({ settings: ["read"] });
    const s = await forSite(data).status();
    const defaults = whatsappDefaults(data);
    return { site: data, installed: s.installed, showButton: s.showButton, e164: s.e164 ?? "", greeting: s.greeting ?? "", defaults };
  });
