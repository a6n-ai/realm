/** The `contact` object a campaign template interpolates against (see CAMPAIGN_VARIABLES). */
export function contactVars(r: { name?: string | null; email?: string | null; vars?: Record<string, unknown> | null }) {
  const name = (r.name ?? "").trim();
  const [first = "", ...rest] = name.split(/\s+/).filter(Boolean);
  return { name, first_name: first, last_name: rest.join(" "), email: r.email ?? "", ...(r.vars ?? {}) };
}
