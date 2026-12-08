import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { users } from "@/db/schema";
import { realtimeBus } from "@/lib/realtime/bus";
import { realtimeConfigFromEnv } from "@foundry/realtime/server";
import { notifyChannel } from "@/lib/realtime/notify";

/**
 * Live bell ping via the realtime Worker; the frame carries only the recipient. Best-effort (the row is durable); does
 * nothing with no realtime Worker.
 */
export interface BroadcastInput {
  userId: bigint;
  publicId: string;
  /** Null for a campaign notification, which has no business event. */
  event: string | null;
  title: string;
  body: string;
  href: string | null;
}

export async function broadcast(input: BroadcastInput): Promise<void> {
  if (realtimeConfigFromEnv() === null) return;
  try {
    const [u] = await db.select({ publicId: users.publicId }).from(users).where(eq(users.id, input.userId)).limit(1);
    if (!u) return;
    const channel = notifyChannel(u.publicId);
    await realtimeBus.publish(channel, { type: "message", channel });
  } catch (err) {
    console.error("broadcast", err);
  }
}
