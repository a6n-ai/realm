"use server";

import { ValidationError } from "@foundry/commons";
import { blockedBy, resolveStatuses } from "@foundry/crm/server";
import type { ActionResult } from "@/lib/actions/action-result";
import { staffAction } from "@/lib/actions/staff-action.d1";
import { currentUserId } from "@/lib/services/session-user.d1";
import { recordAudit } from "@/lib/wire/site-audit.d1";
import { revalidatePublicSite } from "@/lib/wire/site-audit.d1";
import { PLUGINS } from "@/lib/plugins.server";
import { PAYMENT_PLUGIN_IDS, uninstallBlockers } from "@/lib/plugins";

const PLUGIN_PATHS = [
  "/dashboard/settings/integrations",
  "/dashboard/settings/clover",
  "/dashboard/settings",
] as const;

export async function setPluginInstalledAction(id: string, installed: boolean): Promise<ActionResult> {
  return staffAction({ guard: { settings: ["write"] }, revalidate: PLUGIN_PATHS }, async () => {
    const plugin = PLUGINS.find((p) => p.id === id);
    if (!plugin) throw new ValidationError("Unknown plugin");
    // These need finance:manage and their own steps (Stripe also clears its saved customers), so only their page changes them.
    if (PAYMENT_PLUGIN_IDS.includes(id)) throw new ValidationError("Set this up from its own page");

    if (installed) {
      const missing = blockedBy(PLUGINS, id, await resolveStatuses(PLUGINS));
      if (missing.length) throw new ValidationError(`Install ${missing.join(", ")} first`);
    } else {
      const blockers = uninstallBlockers(PLUGINS, id, await resolveStatuses(PLUGINS));
      if (blockers.length) throw new ValidationError(`Remove ${blockers.join(", ")} first`);
    }

    try {
      installed ? await plugin.install() : await plugin.uninstall();
    } catch (e) {
      throw new ValidationError(e instanceof Error ? e.message : "Could not update plugin");
    }

    await recordAudit({
      entity: "integrations",
      entityPublicId: id,
      operation: installed ? "create" : "delete",
      changes: { _action: installed ? `${id}_install` : `${id}_uninstall` },
      createdBy: await currentUserId(),
    });

    // the Reviews nav entry and page follow the plugin install state
    revalidatePublicSite();
  });
}
