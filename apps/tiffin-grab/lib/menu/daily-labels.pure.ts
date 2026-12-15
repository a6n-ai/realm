export type LabelLine = {
  category: string;
  categoryLabel: string;
  dish: string;
  /**
   * The dish's own category when it differs from the slot (Kali Dal picked as a Sabzi side).
   * Kitchen counts group by this — the kitchen cooks the dish, not the slot.
   */
  dishCategory?: { key: string; label: string };
  /** "8oz" — null when the meal size carries no weight for that slot. */
  portion: string | null;
  /** True when the customer never picked and the menu default was used. */
  defaulted: boolean;
  /** An add-on row (extra sabzi…); labels mark it, kitchen counts don't split on it. */
  addon?: boolean;
  /** Count category (roti, rice, weekend dish): portion is the box total ("8 roti"), add-ons folded in (packLines). */
  count?: boolean;
};

export type DeliveryLabel = {
  deliveryPublicId: string;
  orderPublicId: string;
  deploymentId: string;
  customerName: string;
  phone: string | null;
  addressUnit: string | null;
  addressLine: string;
  city: string;
  postalCode: string;
  zoneName: string | null;
  /** From the OptimoRoute pull. Null until routes are planned and pulled for that date. */
  routeDriver: string | null;
  routeStop: number | null;
  planName: string;
  mealSizeName: string;
  /** 1-based; an order for 2 people prints 2 labels, as the kitchen packs 2 tiffins. */
  personIndex: number;
  persons: number;
  /** The eating day this label is for. Equals the sheet date unless the trip carries later days. */
  forDate: string;
  /** "For Tue" on trips carrying several eating days, "Extra · Oct 7" on a moved-in repeat tiffin, else null. */
  forLabel: string | null;
  deliveryNotes: string | null;
  lines: LabelLine[];
  /** A meal plan prints one label per meal: its place among the delivery's meals, from 1. */
  mealIndex?: number;
  /** The meal was filled in automatically, not chosen by the customer. */
  auto?: boolean;
};

/** One row per dish+portion — the "(Main Veg) 8oz Count: 61" line from the sheet. */
export type KitchenCount = {
  category: string;
  categoryLabel: string;
  dish: string;
  portion: string | null;
  count: number;
};

export type DailyLabelSheet = {
  date: string;
  weekStart: string;
  /** Null when no menu week is released for that date — labels cannot be resolved. */
  menuWeekPublicId: string | null;
  labels: DeliveryLabel[];
  counts: KitchenCount[];
  /**
   * Labels per delivery group. Once routes are pulled this is the driver — the real
   * loading order; before that it falls back to delivery zone.
   */
  byRoute: { group: string; labels: number; planned: boolean }[];
  /** Meal deliveries with no dishes to fill them from: they print no label. */
  missingMenu: { deliveryPublicId: string; customerName: string }[];
};

const UNZONED = "Unzoned";

/** Kitchen totals: how many containers of each dish at each size, under the dish's own category. */
export function countBy(labels: DeliveryLabel[]): KitchenCount[] {
  const acc = new Map<string, KitchenCount>();
  for (const label of labels) {
    for (const line of label.lines) {
      const category = line.dishCategory?.key ?? line.category;
      const key = `${category}|${line.dish}|${line.portion ?? ""}`;
      const hit = acc.get(key);
      if (hit) hit.count += 1;
      else
        acc.set(key, {
          category,
          categoryLabel: line.dishCategory?.label ?? line.categoryLabel,
          dish: line.dish,
          portion: line.portion,
          count: 1,
        });
    }
  }
  return [...acc.values()].sort(
    (a, b) =>
      a.categoryLabel.localeCompare(b.categoryLabel) ||
      a.dish.localeCompare(b.dish) ||
      (a.portion ?? "").localeCompare(b.portion ?? ""),
  );
}

export function routeGroupOf(label: DeliveryLabel): string {
  return label.routeDriver ?? label.zoneName ?? UNZONED;
}

export function routeTotals(
  labels: DeliveryLabel[],
): { group: string; labels: number; planned: boolean }[] {
  const acc = new Map<string, { labels: number; planned: boolean }>();
  for (const label of labels) {
    const group = routeGroupOf(label);
    const hit = acc.get(group);
    if (hit) hit.labels += 1;
    else acc.set(group, { labels: 1, planned: label.routeDriver != null });
  }
  return [...acc.entries()]
    .map(([group, v]) => ({ group, ...v }))
    .sort((a, b) => a.group.localeCompare(b.group, undefined, { numeric: true }));
}

/**
 * Print order: driver, then stop number — the sequence the van is loaded in, so the
 * packer works down the pile in the order the driver will hand it over. Falls back to
 * zone then name when a date has not been planned yet.
 */
export function sortForPrinting(labels: DeliveryLabel[]): DeliveryLabel[] {
  return labels.toSorted(
    (a, b) =>
      routeGroupOf(a).localeCompare(routeGroupOf(b), undefined, { numeric: true }) ||
      (a.routeStop ?? Number.MAX_SAFE_INTEGER) - (b.routeStop ?? Number.MAX_SAFE_INTEGER) ||
      a.customerName.localeCompare(b.customerName) ||
      a.personIndex - b.personIndex ||
      a.forDate.localeCompare(b.forDate) ||
      a.deploymentId.localeCompare(b.deploymentId),
  );
}
