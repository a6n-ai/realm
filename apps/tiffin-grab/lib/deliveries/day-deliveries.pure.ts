import { labelDeliveryStatus, type LabelDeliveryStatus } from "@/lib/deliveries/label-status";
import { effectiveAddress, type EffectiveAddressDelivery, type EffectiveAddressOrder } from "./row-state.pure";

export function driverNote(dropOff: string | null, instructions: string | null | undefined): string | null {
  return [dropOff, instructions?.trim()].filter(Boolean).join(" · ") || null;
}

/** Every status shown on Daily labels and the Dispatch Day table — one list so the two pages cannot drift. */
export const STATUS_DAY_STATUSES = ["scheduled", "paused", "skipped", "cancelled"] as const;

export type DayDeliveryStatusRow = {
  deliveryPublicId: string;
  customerName: string;
  orderId: string;
  planName: string;
  mealSizeName: string;
  tiffinUnits: number;
  status: LabelDeliveryStatus;
};

export type StatusRowSource<Id extends string | bigint = string | bigint> = {
  delivery: EffectiveAddressDelivery<Id> & {
    publicId: string;
    status: "scheduled" | "paused" | "skipped" | "cancelled";
    cutoffAt: number;
    optimoCompletionStatus: string | null;
    holidayId?: Id | null;
    tiffinUnits: number;
  };
  order: EffectiveAddressOrder<Id> & {
    deploymentId: string;
  };
  planName: string;
  mealSizeName: string;
};

export function toStatusRows<Id extends string | bigint>(rows: StatusRowSource<Id>[], now: number): DayDeliveryStatusRow[] {
  return rows
    .map((row) => ({
      deliveryPublicId: row.delivery.publicId,
      customerName: effectiveAddress(row.delivery, row.order).fullName,
      orderId: row.order.deploymentId,
      planName: row.planName,
      mealSizeName: row.mealSizeName,
      tiffinUnits: row.delivery.tiffinUnits,
      status: labelDeliveryStatus(
        {
          status: row.delivery.status,
          cutoffAt: row.delivery.cutoffAt,
          optimoCompletionStatus: row.delivery.optimoCompletionStatus,
          holidayId: row.delivery.holidayId == null ? null : 1n,
        },
        now,
      ),
    }))
    .sort((a, b) => a.customerName.localeCompare(b.customerName) || a.orderId.localeCompare(b.orderId));
}
