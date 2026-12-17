"use server";

import { ValidationError } from "@foundry/commons";
import { E164_RE, GREETING_MAX, normalizeE164 } from "@foundry/whatsapp";
import { WHATSAPP_SETTINGS_HREF } from "@foundry/whatsapp/plugin";
import type { ActionResult } from "@/lib/actions/action-result";
import { staffAction } from "@/lib/actions/staff-action";
import { currentUserId } from "@/lib/services/session-service";
import { recordAudit } from "@/lib/identity/audit";
import { parseSite } from "@/lib/brand";
import { revalidatePublicSite } from "@/lib/landing/revalidate-site";
import { forSite } from "@/lib/services/whatsapp/config";

const OPTS = { guard: { settings: ["write"] }, revalidate: [WHATSAPP_SETTINGS_HREF, "/dashboard/settings/integrations"] } as const;

export async function saveWhatsAppSettings(
  input: { showButton: boolean; number: string; /** Blank uses the site's greeting. */ greeting: string },
  siteKey?: string,
): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    const site = parseSite(siteKey);
    const e164 = normalizeE164(input.number);
    const greeting = input.greeting.trim();
    if (e164 && !E164_RE.test(e164)) throw new ValidationError("Enter the number with its country code, for example +1 647 244 9813");
    if (input.showButton && !e164) throw new ValidationError("Add the WhatsApp number to show the chat button");
    if (greeting.length > GREETING_MAX) throw new ValidationError(`The greeting can be at most ${GREETING_MAX} characters`);

    try {
      await forSite(site).update({ showButton: input.showButton, e164: e164 || null, greeting: greeting || null });
    } catch (e) {
      throw new ValidationError(e instanceof Error ? e.message : "Could not save");
    }

    await recordAudit({
      entity: "integrations",
      entityPublicId: "whatsapp",
      operation: "update",
      changes: { _action: "whatsapp_settings", site, showButton: input.showButton, e164: e164 || null, greeting: greeting || null },
      createdBy: await currentUserId(),
    });
    revalidatePublicSite();
  });
}
