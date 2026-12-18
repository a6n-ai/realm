"use server";

import { revalidatePath } from "@/lib/web/cache";
import { reviewNudgeStore } from "@/lib/notifications/review-nudge.service";
import { getSession } from "@/lib/auth/session.d1";

export async function markReviewNudgeDone(): Promise<void> {
  const session = await getSession();
  const email = session?.user?.email;
  if (!email) return;
  await reviewNudgeStore.markDone(email);
  revalidatePath("/me", "layout");
}
