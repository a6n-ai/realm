"use server";

import { ValidationError } from "@foundry/commons";
import { paymentConfigSaveError, paymentConfigSchema, type PaymentConfig } from "@foundry/payments";
import type { ActionResult } from "@/lib/actions/action-result";
import { staffAction } from "@/lib/actions/staff-action.d1";
import { setPaymentConfig } from "@/lib/wire/config-modules.d1";

const OPTS = { guard: { finance: ["manage"] }, revalidate: [["/dashboard/settings/payments", "layout"], "/dashboard/settings/integrations"] } as const;

// Shared Foundry rules: payee handle only for enabled e-Transfer; cash needs no destination.
export async function savePaymentConfig(cfg: PaymentConfig): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    const parsed = paymentConfigSchema.safeParse(cfg);
    if (!parsed.success) throw new ValidationError("Invalid payment configuration");

    const error = paymentConfigSaveError(parsed.data);
    if (error) throw new ValidationError(error);

    await setPaymentConfig(parsed.data);
  });
}
