"use server";

import type { ActionResult } from "@/lib/actions/action-result";
import { staffAction, type StaffActionOpts } from "@/lib/actions/staff-action";
import { currentUserId } from "@/lib/services/session-service";
import { cancelCutoffChange, createCutoffChange, type CutoffChangeInput } from "@/lib/settings/cutoff-changes.service";

// The catalog snapshot and the public pages carry the cutoff hour.
const OPTS: StaffActionOpts = { guard: { settings: ["write"] }, revalidate: ["/dashboard/settings/cutoff"], catalog: true };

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
