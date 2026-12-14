import { type Bus, pickBus, realtimeConfigFromEnv } from "@foundry/realtime/server";
import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Env } from "../../env";
import { readSecret } from "../secrets";
import { type TicketChange, ticketChannels } from "./channels";

export async function realtimeConfig(env: Env): Promise<{ url: string; secret: string } | null> {
  // A Secrets Store binding may reject when its secret does not exist; that is "not configured", not a crash.
  const secret = await readSecret(env.REALTIME_SECRET).catch(() => undefined);
  const config = realtimeConfigFromEnv({ REALTIME_URL: env.REALTIME_URL, REALTIME_SECRET: secret });
  if (env.REALTIME_URL && !config) console.error("realtime not configured");
  return config;
}

export async function realtimeBus(env: Env): Promise<Bus> {
  const config = await realtimeConfig(env);
  // Always an object: pickBus() with nothing would read process.env.
  return pickBus({ REALTIME_URL: config?.url, REALTIME_SECRET: config?.secret });
}

/** Never rejects: a lost live ping must not fail the write that caused it. */
export async function publishTicketChange(env: Env, db: CrmDb, change: TicketChange, ticketId: string): Promise<void> {
  try {
    const [ticket] = await db.all<{ organization_id: string; user_id: string | null }>(
      sql`SELECT t.organization_id, c.user_id FROM tickets t
        LEFT JOIN customers c ON c.id = t.customer_id AND c.organization_id = t.organization_id
        WHERE t.id = ${ticketId}`,
    );
    if (!ticket) return;
    const bus = await realtimeBus(env);
    const channels = ticketChannels(change, { ticketId, organizationId: ticket.organization_id, customerUserId: ticket.user_id });
    // allSettled: one refused publish must not leave the others unawaited.
    const results = await Promise.allSettled(channels.map(async (channel) => bus.publish(channel, { type: "message", channel })));
    for (const r of results) if (r.status === "rejected") console.error("realtime publish", r.reason);
  } catch (err) {
    console.error("realtime publish", err);
  }
}
