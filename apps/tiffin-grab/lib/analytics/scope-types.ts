import type { Visible } from "@/lib/tenant/org-scope";


export type AnalyticsScope = {
  orgIds: Visible;
  /** Every franchise the viewer may see; drill links omit `org` when the scope already covers all of them. */
  visible: Visible;
  fromMs: number;
  toMs: number;
  tz: string;
  /** The URL named no window or a `range=` preset; only then may drill links write a relative form. */
  relative?: boolean;
  plans: string[];
  mealSizes: string[];
  zones: string[];
  /** Tab-only params (method, complaint category/subcategory/status/priority) carried through drill links. */
  extra: Record<string, string[]>;
};

/**
 * Day labels for analytics cards. Epoch-ms buckets always use the app timezone
 * (America/Toronto) via `localDay` / `isoDateInZone` — never the server's UTC day.
 */
export const DATE_BASIS_LABEL = {
  money: "by payment date",
  orders: "by order date",
  deliveries: "by delivery date",
  tickets: "by ticket date",
  leads: "by activity date",
} as const;
