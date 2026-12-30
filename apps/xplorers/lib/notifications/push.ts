import type { AppEvent } from "@/db/d1/schema/wallet";
import { db } from "@/db/d1/client";
import { notifications } from "@/db/d1/schema";
import { runInBackground } from "@foundry/cloud/background";
import { broadcastNotification } from "./broadcast";

/** Materialize an in-app feed row and ping the user's SSE bell. */
export async function pushInAppNotification(input: {
  userId: string;
  event?: AppEvent | null;
  title: string;
  body: string;
  href?: string | null;
}): Promise<{ publicId: string }> {
  const [row] = await db
    .insert(notifications)
    .values({
      userId: input.userId,
      event: input.event ?? null,
      title: input.title,
      body: input.body,
      href: input.href ?? null,
    })
    .returning({ publicId: notifications.publicId });
  if (!row) throw new Error("Failed to create notification");
  // A slow realtime Worker must not stall callers that notify in a loop.
  runInBackground(() => broadcastNotification({ userId: input.userId }), "broadcastNotification");
  return row;
}
