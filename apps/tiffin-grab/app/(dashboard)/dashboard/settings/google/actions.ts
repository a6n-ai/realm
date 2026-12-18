"use server";

import { ValidationError } from "@foundry/commons";
import type { ActionResult } from "@/lib/actions/action-result";
import { staffAction } from "@/lib/actions/staff-action.d1";
import { currentUserId } from "@/lib/services/session-user.d1";
import { recordAudit } from "@/lib/wire/site-audit.d1";
import { db } from "@/db/d1/client";
import { googleConnectionD1 } from "@/lib/google/config.d1";

const googleConnection = googleConnectionD1(db);
import { GOOGLE_SETTINGS_HREF } from "@/lib/google/plugin";
import { fetchAccessToken } from "@/lib/google/token";
import { readKeyUpload } from "@/lib/google/upload";

const OPTS = { guard: { settings: ["write"] }, revalidate: [GOOGLE_SETTINGS_HREF, "/dashboard/settings/integrations"] } as const;

const audit = async (changes: Record<string, unknown>) =>
  recordAudit({ entity: "integrations", entityPublicId: "google", operation: "update", changes, createdBy: await currentUserId() });

export async function saveGoogleKey(upload: FormData): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    const saved = await googleConnection.saveFile(await readKeyUpload(upload));
    await audit({ _action: "google_key_saved", ...saved });
  });
}

export async function removeGoogleKey(): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    const { projectId, clientEmail } = await googleConnection.status();
    await googleConnection.clear();
    await audit({ _action: "google_key_removed", projectId, clientEmail });
  });
}

/** Asks Google for a token. Proves the key is accepted, not that any API or role is set up. */
export async function testGoogleConnection(): Promise<ActionResult> {
  return staffAction({ guard: { settings: ["write"] } }, async () => {
    const account = await googleConnection.account();
    if (!account) throw new ValidationError("Upload a key first");
    await fetchAccessToken(account, ["https://www.googleapis.com/auth/cloud-platform"]);
  });
}
