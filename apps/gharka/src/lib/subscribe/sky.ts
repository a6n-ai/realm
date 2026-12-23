export type Sky = "dawn" | "morning" | "noon" | "dusk" | "night";

/** The part of the day a meal time's card paints. Snacks and staff-made times take it from where they fall around lunch. */
export function skyOf(times: readonly { icon: string | null }[], index: number): Sky {
  const icon = times[index]?.icon;
  if (icon === "sunrise") return "dawn";
  if (icon === "sun") return "noon";
  if (icon === "moon") return "night";
  const noon = times.findIndex((t) => t.icon === "sun");
  return index < (noon < 0 ? times.length / 2 : noon) ? "morning" : "dusk";
}
