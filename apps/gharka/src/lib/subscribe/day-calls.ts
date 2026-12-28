import { DAYS_PER_CALL } from "./schemas";

/** A long selection goes up in several calls: resumes first, latest day first, as the server orders them. */
export function dayCalls(pause: string[], resume: string[]): { pause: string[]; resume: string[] }[] {
  const batches = (list: string[]) => Array.from({ length: Math.ceil(list.length / DAYS_PER_CALL) }, (_, i) => list.slice(i * DAYS_PER_CALL, (i + 1) * DAYS_PER_CALL));
  return [...batches([...resume].sort().reverse()).map((list) => ({ pause: [], resume: list })), ...batches([...pause].sort()).map((list) => ({ pause: list, resume: [] }))];
}
