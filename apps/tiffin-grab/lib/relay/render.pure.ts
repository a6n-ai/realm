export const UNSUBSCRIBE_TOKEN = "{{unsubscribe_url}}";

export type RelayStreamName = "transactional" | "tracked" | "marketing";
export type RelayRenderRow = { event: string; locale: string; vars: Record<string, unknown>; stream: RelayStreamName };
export type RenderedEmail = { subject: string; html: string; text: string };

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

/** Customer-typed values reach the HTML as text, so escape every string at any depth. */
export function escapeVars(v: unknown): unknown {
  if (typeof v === "string") return v.replace(/[&<>"']/g, (c) => ESCAPES[c]!);
  if (Array.isArray(v)) return v.map(escapeVars);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, escapeVars(x)]));
  return v;
}
