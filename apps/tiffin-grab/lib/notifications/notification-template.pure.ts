import { ValidationError } from "@foundry/commons";
import { EVENT_ENTITY, validateTemplateVars, type AppEvent } from "@/lib/notifications/event-entities";

export function assertValidVars(event: AppEvent, body: string): void {
  const unknown = validateTemplateVars(event, body);
  if (unknown.length) throw new ValidationError(`Unknown variables: ${unknown.join(", ")}`);
}

/** Registry-driven placeholder data for previews / test sends, e.g.
 *  { order: { code: "<Order code>", … } }. */
export function sampleVars(event: AppEvent): Record<string, unknown> {
  const e = EVENT_ENTITY[event];
  if (!e) return {};
  const obj: Record<string, string> = {};
  for (const f of e.fields) obj[f.name] = `<${f.label}>`;
  return { [e.entity]: obj };
}

export function sampleMap(event: AppEvent): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [entity, fields] of Object.entries(sampleVars(event))) {
    for (const [k, v] of Object.entries(fields as Record<string, string>)) out[`${entity}.${k}`] = v;
  }
  return out;
}
