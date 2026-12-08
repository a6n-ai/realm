"use client";

import { useTimezone } from "@foundry/design-system/timezone-provider";
import { formatEpoch } from "@/lib/format/datetime";

export function AppDate({ value }: { value: number | string | Date }) {
  const tz = useTimezone();
  return <>{formatEpoch(new Date(value).getTime(), { mode: "date", timeZone: tz })}</>;
}
