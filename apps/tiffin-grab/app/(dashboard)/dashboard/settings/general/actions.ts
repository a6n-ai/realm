"use server";

import { ValidationError } from "@foundry/commons";
import { setAppSettings } from "@/lib/wire/settings.d1";
import type { ActionResult } from "@/lib/actions/action-result";
import { staffAction } from "@/lib/actions/staff-action.d1";
import { CURRENCIES, PHONE_COUNTRIES } from "./options";

// timezone, country and currency show on the public pages and feed the catalog snapshot
export async function saveAppSettings(input: {
  timezone: string;
  currency: string;
  defaultCountry: string | null;
  defaultMaxPauses: number | null;
  defaultMaxPauseDaysTotal: number | null;
  defaultMaxPauseStretchDays: number | null;
  maxTiffinsPerTrip: number;
  moveWindowDays: number;
}): Promise<ActionResult> {
  return staffAction({ guard: { settings: ["write"] }, revalidate: ["/dashboard/settings/general"], catalog: true }, async () => {
    if (!input.timezone) throw new ValidationError("Timezone is required");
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
    // Field by field: a tab opened before the Cutoff page existed still sends cutoffHour.
    await setAppSettings({
      timezone: input.timezone,
      currency: input.currency,
      defaultCountry: input.defaultCountry as Parameters<typeof setAppSettings>[0]["defaultCountry"],
      defaultMaxPauses: input.defaultMaxPauses,
      defaultMaxPauseDaysTotal: input.defaultMaxPauseDaysTotal,
      defaultMaxPauseStretchDays: input.defaultMaxPauseStretchDays,
      maxTiffinsPerTrip: input.maxTiffinsPerTrip,
      moveWindowDays: input.moveWindowDays,
    });
  });
}
