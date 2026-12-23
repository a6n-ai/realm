import { realtimeBus } from "@/lib/realtime/bus";
import { realtimeConfigFromEnv } from "@foundry/realtime/server";
import { notifyChannel } from "@/lib/realtime/notify";

export interface BroadcastInput {
  userId: string;
  publicId: string;
  /** Null for a campaign notification, which has no business event. */
  event: string | null;
  title: string;
  body: string;
  href: string | null;
}

/** Live bell ping via the realtime Worker; the frame carries only the recipient. Best-effort (the row is durable). A user id is the channel key on D1, so no lookup. */
export async function broadcast(input: BroadcastInput): Promise<void> {
  if (realtimeConfigFromEnv() === null) return;
  try {
    const channel = notifyChannel(input.userId);
    await realtimeBus.publish(channel, { type: "message", channel });
  } catch (err) {
    console.error("broadcast", err);
  }
}
