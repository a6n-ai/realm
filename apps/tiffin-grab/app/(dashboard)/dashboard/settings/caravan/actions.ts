"use server";

import { CARAVAN_SETTINGS_HREF } from "@foundry/caravan/plugin";
import type { ActionResult } from "@/lib/actions/action-result";
import { staffAction } from "@/lib/actions/staff-action.d1";
import { caravanConnection } from "@/lib/caravan/connection";
import { currentUserId } from "@/lib/services/session-user.d1";
import { recordAudit } from "@/lib/wire/site-audit.d1";

const OPTS = { guard: { settings: ["write"] }, revalidate: [CARAVAN_SETTINGS_HREF, "/dashboard/settings/integrations", "/dashboard/dispatch"] } as const;

// The key is never part of the audit entry.
const audit = async (action: "caravan_connect" | "caravan_disconnect") =>
  recordAudit({ entity: "integrations", entityPublicId: "caravan", operation: "update", changes: { _action: action }, createdBy: await currentUserId() });

export async function connectCaravanAction(apiKey: string): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    await caravanConnection.connect(apiKey);
    await audit("caravan_connect");
  });
}

export async function disconnectCaravanAction(): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    await caravanConnection.disconnect();
    await audit("caravan_disconnect");
  });
}
