import type { AnalyticsStatCardItem } from "@/components/dashboard/stat-cards";

type Fact = { label: string; value: string };

/** A stat card without React nodes: its footer travels as text. */
export type StatWire = Omit<AnalyticsStatCardItem, "footer" | "icon"> & { footnote?: Fact; lines?: Fact[]; note?: string };
