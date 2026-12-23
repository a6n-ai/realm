"use server";

import { db } from "@/db/d1/client";
import { getSession } from "@/lib/auth/session.d1";
import { revalidatePath } from "@/lib/web/cache";
import { markAllRead, markRead, type Section } from "./section-seen.service.d1";

export async function markReadAction(section: Section): Promise<void> {
  await markRead(db, (await getSession())?.user.id ?? null, section);
}

export async function markAllReadAction(): Promise<void> {
  await markAllRead(db, (await getSession())?.user.id ?? null);
  revalidatePath("/dashboard", "layout");
}
