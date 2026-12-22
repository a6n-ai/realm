import { DELIVERY_TONE } from "@/components/dashboard/analytics/status-tones";
import { LABEL_STATUS as S } from "@/lib/deliveries/label-status";
import type { DayDeliveryStatusRow } from "@/lib/deliveries/day-deliveries.pure";

type Group = keyof typeof DELIVERY_TONE;

/** Dispatch's day labels folded into the four statuses the delivery donuts use. */
const GROUP: Record<DayDeliveryStatusRow["status"], Group> = {
  [S.toBeDelivered]: "scheduled",
  [S.awaitingConfirmation]: "scheduled",
  [S.delivered]: "scheduled",
  [S.paused]: "paused",
  [S.onHold]: "skipped",
  [S.notDelivered]: "skipped",
  [S.holiday]: "skipped",
  [S.cancelled]: "cancelled",
};

export const deliveryGroup = (r: Pick<DayDeliveryStatusRow, "status">): Group => GROUP[r.status];
