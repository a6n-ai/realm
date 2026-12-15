import { round2 } from "@foundry/commons/util/money";
import { periodKey, periodLabel, type Grain } from "./profitability";

export type OrderCostRow = {
  orderPublicId: string;
  deploymentId: string;
  customer: string;
  mealSize: string;
  tiffins: number;
  /** Of `tiffins`, the free ones staff added (complimentary): no selling price and no revenue. */
  free: number;
  /** List price of these tiffins before any discount (order subtotal share). */
  selling: number;
  /** Coupons, staff and catalog discounts on these tiffins (selling minus the net price, ex tax). */
  deductions: number;
  revenue: number;
  food: number;
  driver: number;
  profit: number;
  /** Some tiffins hold items without a cost rate, so food is understated. */
  unrated: boolean;
};

export type OrderPeriod = {
  key: string;
  label: string;
  orders: OrderCostRow[];
  totals: {
    orders: number;
    tiffins: number;
    free: number;
    selling: number;
    deductions: number;
    revenue: number;
    food: number;
    driver: number;
    profit: number;
  };
};

/** @deprecated Prefer OrderPeriod; kept for the weekly table import sites. */
export type OrderWeek = OrderPeriod;

type Acc = Omit<OrderCostRow, "profit">;
type OrderInfo = Pick<OrderCostRow, "orderPublicId" | "deploymentId" | "customer" | "mealSize">;

export type OrderCostTrip<Id extends bigint | string = bigint> = {
  orderId: Id;
  deliveryDate: string;
  tiffins: number;
  free: number;
  selling: number;
  deductions: number;
  revenue: number;
  food: number;
  unrated: boolean;
  order: OrderInfo;
};

const SUM_KEYS = ["tiffins", "free", "selling", "deductions", "revenue", "food", "driver", "profit"] as const;

export function groupOrderCosts<Id extends bigint | string>(
  trips: OrderCostTrip<Id>[],
  driverPerTiffin: number,
  grain: Extract<Grain, "daily" | "weekly">,
  range?: { from: string; to: string },
): OrderPeriod[] {
  const periods = new Map<string, Map<Id, Acc>>();
  for (const t of trips) {
    const key = periodKey(t.deliveryDate, grain);
    const byOrder = periods.get(key) ?? new Map<Id, Acc>();
    const acc = byOrder.get(t.orderId) ?? {
      ...t.order,
      tiffins: 0,
      free: 0,
      selling: 0,
      deductions: 0,
      revenue: 0,
      food: 0,
      driver: 0,
      unrated: false,
    };
    acc.tiffins += t.tiffins;
    acc.free += t.free;
    acc.selling += t.selling;
    acc.deductions += t.deductions;
    acc.revenue += t.revenue;
    acc.food += t.food;
    acc.driver += t.tiffins * driverPerTiffin;
    acc.unrated ||= t.unrated;
    byOrder.set(t.orderId, acc);
    periods.set(key, byOrder);
  }
  return [...periods.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([key, byOrder]) => {
      const rows = [...byOrder.values()]
        .map((a) => ({
          ...a,
          selling: round2(a.selling),
          deductions: round2(a.deductions),
          revenue: round2(a.revenue),
          food: round2(a.food),
          driver: round2(a.driver),
          profit: round2(a.revenue - a.food - a.driver),
        }))
        .sort((a, b) => a.profit - b.profit);
      const sum = (k: (typeof SUM_KEYS)[number]) => round2(rows.reduce((s, r) => s + r[k], 0));
      return {
        key,
        label: periodLabel(key, grain, range),
        orders: rows,
        totals: {
          orders: rows.length,
          tiffins: sum("tiffins"),
          free: sum("free"),
          selling: sum("selling"),
          deductions: sum("deductions"),
          revenue: sum("revenue"),
          food: sum("food"),
          driver: sum("driver"),
          profit: sum("profit"),
        },
      };
    });
}

export function groupOrderWeeks<Id extends bigint | string>(trips: OrderCostTrip<Id>[], driverPerTiffin: number): OrderWeek[] {
  return groupOrderCosts(trips, driverPerTiffin, "weekly");
}
