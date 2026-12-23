/** The address service refuses a repeated name (case-insensitive); this says so while typing. */
export function nameTaken(name: string, others: { label: string }[]): string | undefined {
  const n = name.trim().toLowerCase();
  const hit = n ? others.find((a) => a.label.toLowerCase() === n) : undefined;
  return hit ? `You already have an address called "${hit.label}"` : undefined;
}
