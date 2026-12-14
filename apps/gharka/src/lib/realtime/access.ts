import type { RealtimeRole } from "@foundry/realtime";
import { sql } from "drizzle-orm";
import { type CrmDb, getDb } from "../../db/client";
import type { Env } from "../../env";
import { ConsoleError, requireActor } from "../auth/actor";
import { linkedCustomer } from "../subscribe/current";

export type Who =
  | { kind: "staff"; userId: string; organizationId: string }
  | { kind: "customer"; userId: string; organizationId: string; customerId: string };

export async function whoIsAsking(env: Env, headers: Headers): Promise<Who | null> {
  try {
    const actor = await requireActor(env, headers, { permission: "ticket:read" });
    return { kind: "staff", userId: actor.userId, organizationId: actor.organizationId };
  } catch (err) {
    // Only a refusal means "not staff"; an outage must not turn staff into a customer.
    if (!(err instanceof ConsoleError)) throw err;
  }
  const me = await linkedCustomer(env, headers);
  return me && { kind: "customer", userId: me.user.id, organizationId: me.org, customerId: me.customerId };
}

/** The returned channel is built from the session or the row, never from the input. */
export async function channelAccess(db: CrmDb, who: Who, channel: string): Promise<{ channel: string; userId: string; role: RealtimeRole } | null> {
  const [kind, id, ...rest] = channel.split(":");
  if (!id || rest.length) return null;
  const grant = (name: string) => ({ channel: name, userId: who.userId, role: who.kind });

  if (kind === "notify") return id === who.userId ? grant(`notify:${who.userId}`) : null;
  if (kind === "tickets") return who.kind === "staff" && id === who.organizationId ? grant(`tickets:${who.organizationId}`) : null;
  if (kind !== "ticket") return null;

  const own = who.kind === "customer" ? sql` AND customer_id = ${who.customerId}` : sql``;
  const [ticket] = await db.all<{ id: string }>(sql`SELECT id FROM tickets WHERE id = ${id} AND organization_id = ${who.organizationId}${own}`);
  return ticket ? grant(`ticket:${ticket.id}`) : null;
}

/** The grant for this request's session on this channel, or null when refused. */
export async function authorizeChannel(env: Env, headers: Headers, channel: string) {
  const who = await whoIsAsking(env, headers);
  return who && channelAccess(getDb(env), who, channel);
}
