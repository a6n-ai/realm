import { createServerFn } from "@tanstack/react-start";
import { db } from "@/db/d1/client";
import { parseSite } from "@/lib/brand";
import { healthOrigin, publicOrigin } from "@/lib/routing/apex";
import { appUrlOr, DEFAULT_ORIGIN } from "@/lib/runtime/env";
import { forSite } from "@/lib/services/whatsapp/config.d1";
import { manageHref, serviceStatus } from "@/lib/whatsapp-service/config.d1";
import { guard } from "./guarded";

const site = (raw: unknown) => parseSite(typeof raw === "string" ? raw : undefined);

/** Self-service runs on the TiffinGrab number only. The webhook lives on the app host: Meta does not follow the apex's redirect to it. */
async function selfService() {
  const [status, manageLink] = await Promise.all([serviceStatus(db), manageHref(db)]);
  return { ...status, manageLink, webhookUrl: new URL("/api/webhooks/whatsapp", appUrlOr(DEFAULT_ORIGIN)).href };
}

export const loadWhatsApp = createServerFn({ method: "GET" })
  .validator(site)
  .handler(async ({ data }) => {
    await guard({ settings: ["read"] });
    const [s, service] = await Promise.all([forSite(data).status(), data === "tiffingrab" ? selfService() : null]);
    return { service, site: data, installed: s.installed, showButton: s.showButton, e164: s.e164 ?? "", greeting: s.greeting ?? "", link: `${data === "healthgrab" ? healthOrigin() : publicOrigin()}/wa` };
  });
