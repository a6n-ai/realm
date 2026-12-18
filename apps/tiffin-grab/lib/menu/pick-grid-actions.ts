"use server";

import { db } from "@/db/d1/client";
import { dishFactLines } from "@/lib/landing/health-dishes.pure";
import { assertCanManageOrder } from "@/lib/wire/order-access.d1";
import { caller } from "@/lib/wire/caller.d1";
import { loadPickGrid as loadPickGridD1, type PickGrid } from "./pick-grid-actions.d1";

export type { PickGrid };

/** The meals grid for the eating days one trip covers. Staff or the order's owner only: the check runs before anything is read. */
export async function loadPickGrid(
  orderId: string,
  dates: string[],
  opts: {
    /** Swaps chosen in the sheet but not written yet — folded into cells and portions. */
    provisionalSwaps?: { forDate: string; fromCategory: string; toCategory: string; qtyFrom: number; qtyTo: number; fromRow?: number | null; receiveTu?: number | null }[];
    /** Applied swaps the sheet has marked for undo on Done — excluded from portions. */
    omitSwapPublicIds?: string[];
  } = {},
): Promise<{ ok: true; grid: PickGrid | null } | { error: string }> {
  try {
    await assertCanManageOrder(orderId);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Not found" };
  }
  return loadPickGridD1(db, await caller(), orderId, dates, { ...opts, dishFactLines });
}
