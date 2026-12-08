"use server";

import { ValidationError } from "@foundry/commons";
import { setAppSettings } from "@/lib/deliveries/set-app-settings";
import type { ActionResult } from "@/lib/actions/action-result";
import { staffAction, type StaffActionOpts } from "@/lib/actions/staff-action";
import { currentUserId } from "@/lib/services/session-service";
import { cancelCutoffChange, createCutoffChange, type CutoffChangeInput } from "@/lib/settings/cutoff-changes.service";

const OPTS: StaffActionOpts = { guard: { settings: ["write"] }, revalidate: ["/dashboard/settings/cutoff"] };

export async function saveCutoffHour(cutoffHour: number): Promise<ActionResult> {
  // the catalog snapshot carries the hour
  return staffAction({ ...OPTS, catalog: true }, async () => {
    if (!Number.isInteger(cutoffHour) || cutoffHour < 0 || cutoffHour > 23) {
      throw new ValidationError("Cutoff hour must be an integer 0–23");
    }
    await setAppSettings({ cutoffHour });
  });
}

export async function createCutoffChangeAction(input: CutoffChangeInput): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    await createCutoffChange(input, await currentUserId());
    return "Cutoff change saved. Customers are being told.";
  });
}

export async function cancelCutoffChangeAction(publicId: string): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    await cancelCutoffChange(publicId, await currentUserId());
    return "Cutoff change cancelled. Customers are being told.";
  });
}
