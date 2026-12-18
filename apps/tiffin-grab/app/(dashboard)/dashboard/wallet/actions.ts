"use server";

import { z } from "zod";
import { parseInput, staffAction } from "@/lib/actions/staff-action.d1";
import type { ActionResult } from "@/lib/actions/action-result";
import { currentUserId } from "@/lib/services/session-user.d1";
import { awardCustomerBroadcast } from "@/lib/wire/groups-wallet.d1";

const broadcastSchema = z.object({
  userPublicIds: z.array(z.string().trim().min(1)).min(1),
  coins: z.number().int().min(0),
  memo: z.string().trim().max(200).optional(),
});

export type CustomerBroadcastResult = { awarded: number; coinsPerCustomer: number; capped: number };

export async function broadcastCustomerPayout(input: unknown): Promise<ActionResult<CustomerBroadcastResult>> {
  return staffAction({ guard: { wallet: ["give"] }, revalidate: [["/dashboard/wallet", "layout"]] }, async () => {
    const data = parseInput(broadcastSchema, input);
    return awardCustomerBroadcast(data.userPublicIds, data.coins, data.memo, await currentUserId());
  });
}
