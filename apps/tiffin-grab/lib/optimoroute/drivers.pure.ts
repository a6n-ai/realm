import type { PENDING } from "@/lib/payments/status";

// OptimoRoute exposes no driver-roster endpoint: a driver's serial/name pair only exists on a route it has already
// planned (pull.ts stores it on deliveries), so it is read back rather than kept in a stale-cache table.
export type KnownDriver = { driverSerial: string; driverName: string | null };

export type DispatchRow = {
  orderNo: string;
  /** The food category's name ("Indian", "Health"). */
  category: string;
  customerName: string;
  phone: string | null;
  /** Tiffins on this stop; a trip carrying several eating days is more than one per person. */
  tiffinUnits: number;
  coveredDates: string[];
  coverage: string | null;
  /** Same text the push sends: unit, driver note, coverage, per-day dishes. */
  notes: string;
  routeDriverSerial: string | null;
  routeDriverName: string | null;
  routeStopNumber: number | null;
  routeSyncedAt: number | null;
};

export type PaymentHeldRow = {
  deliveryPublicId: string;
  orderPublicId: string;
  customerName: string;
  phone: string | null;
  paymentStatus: (typeof PENDING)[number];
  amount: string;
  reference: string | null;
};

