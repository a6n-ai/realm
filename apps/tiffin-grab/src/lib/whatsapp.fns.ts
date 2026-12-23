import { createServerFn } from "@tanstack/react-start";
import { parseSite } from "@/lib/brand";
import { healthOrigin, publicOrigin } from "@/lib/routing/apex";
import { forSite } from "@/lib/services/whatsapp/config.d1";
import { guard } from "./guarded";

const site = (raw: unknown) => parseSite(typeof raw === "string" ? raw : undefined);

export const loadWhatsApp = createServerFn({ method: "GET" })
  .validator(site)
  .handler(async ({ data }) => {
    await guard({ settings: ["read"] });
    const s = await forSite(data).status();
    return { site: data, installed: s.installed, showButton: s.showButton, e164: s.e164 ?? "", greeting: s.greeting ?? "", link: `${data === "healthgrab" ? healthOrigin() : publicOrigin()}/wa` };
  });
