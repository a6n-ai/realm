import type { z } from "zod";
import type { Actor } from "./auth/actor";
import type { Permission } from "./auth/permissions";

export type ActionResult<T = unknown> = ({ ok: true } & T) | { ok: false; code: string };

const forbidden = { ok: false, code: "forbidden" } as const;
const invalid = { ok: false, code: "invalid" } as const;

// Permission first, then the schema.
export function gate<S extends z.ZodType>(
  permission: Permission,
  schema: S,
  actor: Actor,
  input: unknown,
): { data: z.output<S> } | { refusal: typeof forbidden | typeof invalid } {
  if (!actor.permissions.includes(permission)) return { refusal: forbidden };
  const parsed = schema.safeParse(input);
  return parsed.success ? { data: parsed.data } : { refusal: invalid };
}
