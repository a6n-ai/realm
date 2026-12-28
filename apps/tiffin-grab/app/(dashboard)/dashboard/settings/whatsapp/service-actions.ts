"use server";

import { WHATSAPP_SETTINGS_HREF } from "@foundry/whatsapp/plugin";
import { db } from "@/db/d1/client";
import type { ActionResult } from "@/lib/actions/action-result";
import { staffAction } from "@/lib/actions/staff-action.d1";
import { currentUserId } from "@/lib/services/session-user.d1";
import { recordAudit } from "@/lib/wire/site-audit.d1";
import { saveService, serviceState, setServiceOn, type ServiceField } from "@/lib/whatsapp-service/config.d1";
import { checkConnection } from "@/lib/whatsapp-service/meta-api";

const OPTS = { guard: { settings: ["write"] }, revalidate: [WHATSAPP_SETTINGS_HREF] } as const;

// Names of fields only, never what is in them.
async function audit(changes: { _action: "whatsapp_service_settings"; changed: ServiceField[] } | { _action: "whatsapp_service_switch"; on: boolean }) {
  await recordAudit({ entity: "integrations", entityPublicId: "whatsapp", operation: "update", changes, createdBy: await currentUserId() });
}

/** Asks Meta about what is saved at this moment. */
async function checkSaved(): Promise<{ ok: true } | { ok: false; reason: string }> {
  const saved = await serviceState(db);
  if (saved.state === "unset" || !saved.e164 || !saved.phoneNumberId || !saved.formId) return { ok: false, reason: "Save every field first, then check." };
  return checkConnection(saved);
}

/** Send only what was edited: a field left out, or a blank token or secret, keeps the saved value. */
export async function saveWhatsAppService(input: Partial<Record<ServiceField, string>>): Promise<ActionResult<{ turnedOff: boolean }>> {
  return staffAction(OPTS, async () => {
    const { changed, turnedOff } = await saveService(db, input);
    if (changed.length > 0) await audit({ _action: "whatsapp_service_settings", changed });
    if (turnedOff) await audit({ _action: "whatsapp_service_switch", on: false });
    return { turnedOff };
  });
}

export async function setWhatsAppServiceOn(on: boolean): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    if (await setServiceOn(db, on, checkSaved)) await audit({ _action: "whatsapp_service_switch", on });
  });
}

/** A failed check is an answer, not an error: `reason` is set only then. */
export async function checkWhatsAppService(): Promise<ActionResult<{ passed: boolean; reason?: string }>> {
  return staffAction(OPTS, async () => {
    const result = await checkSaved();
    return result.ok ? { passed: true } : { passed: false, reason: result.reason };
  });
}
