import { ValidationError } from "@foundry/commons";

export type DraftPick = { delivery: number; dishId: string; quantity: number };

const MAX_DRAFT_ENTRIES = 200;

/**
 * Checks what a customer chose at checkout, before the order exists. The input is untrusted: a malformed shape is refused, duplicates
 * are added up, dishes not on that delivery's released week (or unknown) are dropped, and no delivery may hold more meals than it
 * carries. `null` when nothing is left. `listedFor` is the dishes the delivery's date lists (null when its week is not released).
 */
export async function cleanDraftPicksWith(
  input: unknown,
  planned: { date: string; units: number }[],
  listedFor: (date: string) => Promise<string[] | null>,
): Promise<DraftPick[] | null> {
  if (input === undefined || (Array.isArray(input) && input.length === 0)) return null;
  const invalid = () => new ValidationError("Invalid dish choices");
  if (!Array.isArray(input) || input.length > MAX_DRAFT_ENTRIES) throw invalid();
  const summed = new Map<string, DraftPick>();
  for (const entry of input as unknown[]) {
    if (typeof entry !== "object" || entry === null) throw invalid();
    const { delivery, dishId, quantity } = entry as Record<string, unknown>;
    if (!Number.isInteger(delivery) || (delivery as number) < 0 || (delivery as number) >= planned.length) throw invalid();
    if (typeof dishId !== "string" || dishId.length === 0 || dishId.length > 64) throw invalid();
    if (!Number.isInteger(quantity) || (quantity as number) < 0) throw invalid();
    if (quantity === 0) continue;
    const key = `${delivery}:${dishId}`;
    const hit = summed.get(key);
    if (hit) hit.quantity += quantity as number;
    else summed.set(key, { delivery: delivery as number, dishId, quantity: quantity as number });
  }
  const picks = [...summed.values()];
  if (!picks.length) return null;
  const listed = new Map<number, Set<string>>();
  for (const index of new Set(picks.map((p) => p.delivery))) listed.set(index, new Set((await listedFor(planned[index]!.date)) ?? []));
  const kept = picks.filter((p) => listed.get(p.delivery)!.has(p.dishId));
  for (const [index, delivery] of planned.entries()) {
    const total = kept.filter((p) => p.delivery === index).reduce((n, p) => n + p.quantity, 0);
    if (total > delivery.units) throw new ValidationError("Too many meals chosen for one delivery");
  }
  return kept.length ? kept : null;
}
