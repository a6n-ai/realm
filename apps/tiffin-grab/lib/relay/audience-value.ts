export type Segment = { minOrderCount?: number; minTotalSpend?: number; lastOrderAfter?: number };
export type AudienceChoice = { kind: "none" } | { kind: "active" } | { kind: "group"; groupId: string } | { kind: "segment"; segment: Segment };

const FIELDS = ["minOrderCount", "minTotalSpend", "lastOrderAfter"] as const;

const cleanSegment = (raw: Record<string, unknown>): Segment => {
  const out: Segment = {};
  for (const f of FIELDS) if (typeof raw[f] === "number" && Number.isFinite(raw[f])) out[f] = raw[f] as number;
  return out;
};

/** The string Relay stores as a campaign's audience and sends back to the audience hook (lib/relay/audience.ts reads it). */
export function audienceValue(c: AudienceChoice): string | null {
  if (c.kind === "active") return "active_customers";
  if (c.kind === "group") return c.groupId ? `group:${c.groupId}` : null;
  if (c.kind === "segment") {
    const segment = cleanSegment(c.segment);
    return Object.keys(segment).length ? `segment:${JSON.stringify(segment)}` : null;
  }
  return null;
}

export function parseAudienceValue(value: string | null): AudienceChoice {
  if (value === "active_customers") return { kind: "active" };
  if (value?.startsWith("group:") && value.length > "group:".length) return { kind: "group", groupId: value.slice("group:".length) };
  if (value?.startsWith("segment:")) {
    try {
      const raw: unknown = JSON.parse(value.slice("segment:".length));
      if (raw && typeof raw === "object" && !Array.isArray(raw)) return { kind: "segment", segment: cleanSegment(raw as Record<string, unknown>) };
    } catch {
      return { kind: "none" };
    }
  }
  return { kind: "none" };
}
