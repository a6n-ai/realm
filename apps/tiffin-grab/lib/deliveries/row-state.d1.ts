import { sql } from "drizzle-orm";
import * as s from "@/db/d1/schema";

// Correlated subqueries name `deliveries.id` directly so single-table selects (where Drizzle strips outer column prefixes) stay correlated to the outer row.
/** An ordinary delivery a holiday added at plan end points back at this row: its tiffins are already re-homed. */
export const HAS_HOLIDAY_EXTRA = sql`exists (select 1 from deliveries hx where hx.holiday_extra_for_delivery_id = deliveries.id)`;

/**
 * A row whose tiffin already left: merged into another trip, replaced by a make-up, or stood in
 * for by the days a holiday added. It keeps its date (and its status) but carries nothing, so it
 * must never be put back on the schedule.
 */
export const MOVED_AWAY = sql`(${s.deliveries.mergedIntoDeliveryId} is not null or exists (select 1 from deliveries mv where mv.makeup_for_delivery_id = deliveries.id or mv.holiday_extra_for_delivery_id = deliveries.id))`;

/**
 * A delivery row still holds its date: not cancelled, and its tiffin was not handed to
 * another row (merged, made up, or given a holiday's extra day). A skipped day made up
 * earlier must not stretch the plan past its real last tiffin.
 */
export const HOLDS_DAY = sql`(${s.deliveries.status} <> 'cancelled' and not ${MOVED_AWAY})`;

/** Another row points at this one (a make-up, a merge or a holiday extra), so it cannot be dropped. */
export const POINTED_AT = sql`exists (select 1 from deliveries c where c.makeup_for_delivery_id = deliveries.id or c.merged_into_delivery_id = deliveries.id or c.holiday_extra_for_delivery_id = deliveries.id)`;

export {
  ADDRESS_OVERRIDE_COLUMNS, effectiveAddress, handedOnIds, hasAddressOverride,
  type AddressOverrideRow, type EffectiveAddressDelivery, type EffectiveAddressOrder,
} from "./row-state.pure";
