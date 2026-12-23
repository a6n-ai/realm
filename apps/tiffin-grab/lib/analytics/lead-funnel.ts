/** Pipeline order; a lead at a later stage passed through every earlier one. */
export const LEAD_PIPELINE = ["new", "contacted", "follow_up", "converted"] as const;
export type PipelineStage = (typeof LEAD_PIPELINE)[number];

/**
 * The first step counts every lead, lost ones too (where they dropped out is unknown). `quoted` rows fold into
 * follow_up.
 */
export function reachedStages(counts: Record<string, number>): { key: PipelineStage; reached: number }[] {
  const at = (k: string) => (k === "follow_up" ? (counts.follow_up ?? 0) + (counts.quoted ?? 0) : (counts[k] ?? 0));
  const all = LEAD_PIPELINE.reduce((s, k) => s + at(k), 0) + at("lost");
  return LEAD_PIPELINE.map((key, i) => ({
    key,
    reached: i === 0 ? all : LEAD_PIPELINE.slice(i).reduce((s, k) => s + at(k), 0),
  }));
}
