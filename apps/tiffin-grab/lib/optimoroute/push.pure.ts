import type { OptimoOrderPayload } from "./client";

export type PlannedOrder = {
  /** Stable across customer renames, unlike legacy name-numbered stops. */
  orderNo: string;
  customerName: string;
  address: string;
  city: string;
  postalCode: string;
  durationMins: number;
  notes: string;
  tiffinUnits: number;
  coveredDates: string[];
  coverage: string | null;
  phone: string | null;
  plan: string;
  payload: OptimoOrderPayload;
};

export type PushPreview = {
  date: string;
  create: PlannedOrder[];
  update: PlannedOrder[];
  /**
   * On OptimoRoute for this date but not in our scheduled set. Two very different kinds,
   * hence `ours`: a delivery of ours that was paused/skipped/cancelled, versus a stop
   * created by something else entirely. The OptimoRoute account is shared with another
   * business, so most entries here are usually not ours to touch.
   */
  remove: {
    orderNo: string;
    driver: string | null;
    address: string | null;
    ours: boolean;
    /** Foreign-looking stop whose name matches a real customer — display-only, changes nothing about removal. */
    hint: { name: string; publicId: string; hasActiveOrder: boolean } | null;
  }[];
  unchangedCount: number;
};

/** 10 digits, country code stripped — the format the driver app dials. */
export function normalisePhone(phone: string | null | undefined): string {
  if (!phone) return "";
  const digits = phone.toString().replace(/\D/g, "");
  if (digits.length === 10) return digits;
  if (digits.length === 11 && digits.startsWith("1")) return digits.slice(1);
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  return digits;
}

export type PushOutcome = {
  orderNo: string;
  customerName: string;
  ok: boolean;
  message: string;
};

export type PushResult = {
  date: string;
  pushed: number;
  failed: number;
  /** Stale stops found but NOT touched — removal is a separate, confirmed action. */
  staleCount: number;
  outcomes: PushOutcome[];
};

export type RemoveResult = {
  date: string;
  removed: number;
  failed: number;
  /** Asked for but no longer stale by the time we checked — deliberately left alone. */
  skipped: string[];
  outcomes: PushOutcome[];
};

export type DeliveryActivity = { id: string; type: string; note: string | null; createdAt: number };
