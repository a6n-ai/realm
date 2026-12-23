export type Segment = { minOrderCount?: number; minTotalSpend?: number; lastOrderAfter?: number };
/** Who a campaign goes to: any mix of the sources, each person mailed once. */
export type Selection = { active: boolean; lists: string[]; groups: string[]; segment: Segment };

export const emptySelection = (): Selection => ({ active: false, lists: [], groups: [], segment: {} });

const FIELDS = ["minOrderCount", "minTotalSpend", "lastOrderAfter"] as const;

const record = (raw: unknown): Record<string, unknown> | null =>
  raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;

const cleanSegment = (raw: unknown): Segment => {
  const from = record(raw) ?? {};
  const out: Segment = {};
  for (const f of FIELDS) if (typeof from[f] === "number" && Number.isFinite(from[f])) out[f] = from[f] as number;
  return out;
};

const ids = (raw: unknown): string[] => (Array.isArray(raw) ? raw.filter((id): id is string => typeof id === "string" && id !== "") : []);

const json = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/**
 * The string Relay stores as a campaign's audience and sends back to the audience hook (lib/relay/audience.ts reads it).
 * Keys are one letter because Relay caps the string at 1000 characters (about 45 lists).
 */
export function audienceValue({ active, lists, groups, segment }: Selection): string | null {
  const s = cleanSegment(segment);
  const value = {
    ...(active ? { a: 1 } : {}),
    ...(lists.length ? { l: lists } : {}),
    ...(groups.length ? { g: groups } : {}),
    ...(Object.keys(s).length ? { s } : {}),
  };
  return Object.keys(value).length ? `mix:${JSON.stringify(value)}` : null;
}

/** Also reads the one-source forms that earlier campaigns still hold. */
export function parseAudienceValue(value: string | null): Selection {
  const none = emptySelection();
  if (value === "active_customers") return { ...none, active: true };
  if (value?.startsWith("group:")) return { ...none, groups: ids([value.slice("group:".length)]) };
  if (value?.startsWith("segment:")) return { ...none, segment: cleanSegment(json(value.slice("segment:".length))) };
  if (value?.startsWith("mix:")) {
    const raw = record(json(value.slice("mix:".length)));
    if (raw) return { active: raw.a === 1, lists: ids(raw.l), groups: ids(raw.g), segment: cleanSegment(raw.s) };
  }
  return none;
}
