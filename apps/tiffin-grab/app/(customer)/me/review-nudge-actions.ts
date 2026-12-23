"use server";

import { revalidatePath } from "@/lib/web/cache";
import { db } from "@/db/d1/client";
import { reviewNudgeStoreD1 } from "@/lib/notifications/review-nudge.service.d1";

const reviewNudgeStore = reviewNudgeStoreD1(db);
import { getSession } from "@/lib/auth/session.d1";

export async function markReviewNudgeDone(): Promise<void> {
  const session = await getSession();
  const email = session?.user?.email;
  if (!email) return;
  await reviewNudgeStore.markDone(email);
  revalidatePath("/me", "layout");
}
