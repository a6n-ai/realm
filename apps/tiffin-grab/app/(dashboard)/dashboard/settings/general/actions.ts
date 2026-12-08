"use server";

import { ValidationError } from "@foundry/commons";
import { setAppSettings } from "@/lib/deliveries/set-app-settings";
import type { ActionResult } from "@/lib/actions/action-result";
import { staffAction, type StaffActionOpts } from "@/lib/actions/staff-action";
import { currentUserId } from "@/lib/services/session-service";
import { cancelCutoffChange, createCutoffChange, type CutoffChangeInput } from "@/lib/settings/cutoff-changes.service";
import { CURRENCIES, PHONE_COUNTRIES } from "./options";

// timezone, country and currency show on the public pages and feed the catalog snapshot
export async function saveAppSettings(input: {
  timezone: string;
  cutoffHour: number;
  currency: string;
  defaultCountry: string | null;
  defaultMaxPauses: number | null;
  defaultMaxPauseDaysTotal: number | null;
  defaultMaxPauseStretchDays: number | null;
}): Promise<ActionResult> {
  return staffAction({ guard: { settings: ["write"] }, revalidate: ["/dashboard/settings/general"], catalog: true }, async () => {
    if (!input.timezone) throw new ValidationError("Timezone is required");
    if (!Number.isInteger(input.cutoffHour) || input.cutoffHour < 0 || input.cutoffHour > 23) {
      throw new ValidationError("Cutoff hour must be an integer 0–23");
    }
    if (!CURRENCIES.includes(input.currency as (typeof CURRENCIES)[number])) {
      throw new ValidationError("Unsupported currency");
    }
    if (input.defaultCountry !== null && !PHONE_COUNTRIES.includes(input.defaultCountry as (typeof PHONE_COUNTRIES)[number])) {
      throw new ValidationError("Unsupported default country");
    }
    for (const [label, v] of [
      ["Default max pauses", input.defaultMaxPauses],
      ["Default max pause days total", input.defaultMaxPauseDaysTotal],
      ["Default max pause stretch days", input.defaultMaxPauseStretchDays],
    ] as const) {
      if (v !== null && (!Number.isInteger(v) || v < 0)) throw new ValidationError(`${label} must be a non-negative integer or blank`);
    }
    await setAppSettings(input as Parameters<typeof setAppSettings>[0]);
  });
}

const CUTOFF_OPTS: StaffActionOpts = { guard: { settings: ["write"] }, revalidate: ["/dashboard/settings/general"] };

export async function createCutoffChangeAction(input: CutoffChangeInput): Promise<ActionResult> {
  return staffAction(CUTOFF_OPTS, async () => {
    await createCutoffChange(input, await currentUserId());
    return "Cutoff change saved. Customers are being told.";
  });
}

export async function cancelCutoffChangeAction(publicId: string): Promise<ActionResult> {
  return staffAction(CUTOFF_OPTS, async () => {
    await cancelCutoffChange(publicId, await currentUserId());
    return "Cutoff change cancelled. Customers are being told.";
  });
}
