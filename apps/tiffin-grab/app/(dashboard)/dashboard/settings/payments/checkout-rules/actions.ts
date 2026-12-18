"use server";

import { z } from "zod";
import { parseInput, staffAction } from "@/lib/actions/staff-action.d1";
import type { ActionResult } from "@/lib/actions/action-result";
import { db } from "@/db/d1/client";
import { setProvinceTaxesD1 } from "@/lib/settings/config.d1";
import { currentUserId } from "@/lib/services/session-user.d1";
import { PROVINCES } from "@/lib/tax/canada";

const taxLineSchema = z.object({
  name: z.string().trim().min(1).max(20),
  ratePct: z.number().min(0).max(100),
});
// Keyed only by known province codes, so a crafted request can't park rates
// under a key checkout would never read (or would misread).
// partialRecord: the form sends only the provinces that differ from the defaults, and record() would require all of them.
const provinceTaxesSchema = z.partialRecord(z.enum(PROVINCES), z.array(taxLineSchema).max(4));

export async function setProvinceTaxesAction(input: unknown): Promise<ActionResult> {
  return staffAction({ guard: { finance: ["manage"] }, revalidate: ["/dashboard/settings/payments/checkout-rules"] }, async () => {
    await setProvinceTaxesD1(db, parseInput(provinceTaxesSchema, input), await currentUserId());
  });
}
