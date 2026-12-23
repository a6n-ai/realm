import type { DayOfWeek } from "@/db/schema/enums";

export type CategoryCutoff = { key: string; name: string; weekday: DayOfWeek | null; hour: number | null };
