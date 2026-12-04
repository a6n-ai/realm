import type { AnalyticsStatCardItem } from "@/components/dashboard/stat-cards";

/** A stat card without React nodes: its footer travels as text. */
export type StatWire = Omit<AnalyticsStatCardItem, "footer" | "icon"> & { footnote?: { label: string; value: string }; note?: string };
