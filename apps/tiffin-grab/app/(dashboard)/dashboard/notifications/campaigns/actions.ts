"use server";

import { redirect } from "@/lib/web/navigation";
import { createCampaign } from "@/lib/wire/campaign-routes.d1";
import { requirePermission } from "@/lib/auth/guards.d1";
import { assertOldEngineOpen } from "@/lib/relay/old-engine-gate.d1";

/** Draft-first: the campaign exists from the first click, so autosave has somewhere to write. */
export async function createDraftCampaign(formData: FormData): Promise<void> {
  await requirePermission({ notification: ["write"] });
  assertOldEngineOpen(null);
  const channel = formData.get("channel");
  const picked = channel === "sms" || channel === "whatsapp" ? channel : "email";
  const { publicId } = await createCampaign({ name: "Untitled campaign", channels: [picked], audience: {} });
  redirect(`/dashboard/notifications/campaigns/${publicId}?step=content`);
}
