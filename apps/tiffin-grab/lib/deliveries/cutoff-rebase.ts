import { cutoffOpenSql } from "@/lib/dates/cutoff-sql";
import { and, eq, gte, lte } from "drizzle-orm";
import { db, type Tx } from "@/db/client";
import { deliveries } from "@/db/schema";
import { cutoffAtFor, type CutoffSettings } from "@/lib/settings/cutoff-hour";

/** Re-stamps cutoffAt on still-open delivery rows after the cutoff hour, a dated change or the timezone changes. */
export async function rebaseOpenCutoffs(
  settings: CutoffSettings,
  range?: { fromDate: string; untilDate: string | null },
  tx: Tx | typeof db = db,
): Promise<void> {
  // Missed-ness must stay monotonic: rows whose cutoff already passed are terminal (they may
  // already have spawned a make-up). Only future rows adopt the new cutoff. Take values just
  // read from the database rather than getAppSettings(), which may still serve a stale cached read.
  const now = Date.now();
  // One write per delivery date, not per row: prod holds thousands of future rows, and a
  // row-by-row loop could outrun the request.
  const dates = await tx.selectDistinct({ deliveryDate: deliveries.deliveryDate })
    .from(deliveries).where(and(
      cutoffOpenSql(now),
      range && gte(deliveries.deliveryDate, range.fromDate),
      range?.untilDate ? lte(deliveries.deliveryDate, range.untilDate) : undefined,
    ));
  for (const { deliveryDate } of dates) {
    // Re-check cutoffAt > now on the write itself: a row whose cutoff lapsed since the SELECT is terminal,
    // and a new future cutoff would double-count a paid drop.
    await tx.update(deliveries)
      .set({ cutoffAt: cutoffAtFor(deliveryDate, settings) })
      .where(and(eq(deliveries.deliveryDate, deliveryDate), cutoffOpenSql(now)));
  }
}
