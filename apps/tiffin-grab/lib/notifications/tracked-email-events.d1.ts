import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { eventCategory } from "./events";

export async function getTrackedEmailEventsD1(db: Db): Promise<string[]> {
  const [row] = await db.select({ v: s.app.trackedEmailEvents }).from(s.app).limit(1);
  return row?.v ?? [];
}

/** The settings row is single: account events can never be tracked. */
export async function setTrackedEmailEventsD1(db: Db, events: string[]): Promise<void> {
  const cleaned = [...new Set(events.filter((e) => e && eventCategory(e) !== "account"))];
  await db.update(s.app).set({ trackedEmailEvents: cleaned } as never);
}
