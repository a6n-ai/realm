"use server";

import type { ActionResult } from "@/lib/actions/action-result";
import { staffAction, type StaffActionOpts } from "@/lib/actions/staff-action.d1";
import { currentUserId } from "@/lib/services/session-service";
import { setCategoryCutoff } from "@/lib/settings/category-cutoff.service";
import { cancelCutoffChange, createCutoffChange, type CutoffChangeInput } from "@/lib/settings/cutoff-changes.service";

// The catalog snapshot and the public pages carry the cutoff hour.
const OPTS: StaffActionOpts = { guard: { settings: ["write"] }, revalidate: ["/dashboard/settings/cutoff"], catalog: true };

export async function createCutoffChangeAction(input: CutoffChangeInput): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    await createCutoffChange(input, await currentUserId());
    return input.notify === false ? "Cutoff change saved. Customers were not told." : "Cutoff change saved. Customers are being told.";
  });
}

export async function cancelCutoffChangeAction(publicId: string, notify = true): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    await cancelCutoffChange(publicId, await currentUserId(), notify);
    return notify ? "Cutoff change cancelled. Customers are being told." : "Cutoff change cancelled. Customers were not told.";
  });
}

export async function saveCategoryCutoffAction(input: Parameters<typeof setCategoryCutoff>[0]): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    await setCategoryCutoff(input, await currentUserId());
    return "Cutoff saved";
  });
}
