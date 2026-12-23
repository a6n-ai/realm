import { createLogger } from "@foundry/commons/logger";
import { eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { relayOptOutRefusal } from "@/lib/relay/campaign-optout";
import { notifyFrom, notifySendRate } from "@/lib/runtime/env";
import { buildAppHandlers } from "./handlers.d1";
import { campaignConfig } from "./campaign-config.d1";
import { dueScheduledCampaignIds } from "./campaign-schedule.d1";
import { campaignDepsD1 } from "./deps.d1";
import { createRateLimiter, drainPending as drain } from "./engine/drain.d1";
import { sendScheduledCampaign } from "./engine/campaign-routes.d1";

const log = createLogger("campaign-schedule-send");

async function userEmail(db: Db, id: string) {
  const [u] = await db.select({ email: s.users.email }).from(s.users).where(eq(s.users.id, id));
  return u?.email ?? null;
}

export async function drainPending(db: Db, limit = 25, maxBatches = 20): Promise<number> {
  // Relay checks brand opt-outs only when told the sender.
  const from = (await campaignConfig(db))?.sender.email ?? notifyFrom().email;
  return drain(
    db,
    {
      handlers: await buildAppHandlers(db),
      rateLimiter: createRateLimiter(notifySendRate()),
      // A transient failure stays pending so the Queue retry re-sends it; a permanent one ends failed.
      maxAttempts: 3,
      beforeSend: (row) => relayOptOutRefusal(row, from, (id) => userEmail(db, id)),
    },
    limit,
    maxBatches,
  );
}

export async function materializeDue(db: Db): Promise<number> {
  const due = await dueScheduledCampaignIds(db);
  let queued = 0;
  for (const id of due) {
    // Re-checked at send time: a scheduled campaign stays editable, and may have been unscheduled a moment ago.
    const r = await sendScheduledCampaign(db, campaignDepsD1(db), id, { footerConfigured: !!(await campaignConfig(db)) });
    if (r.blocked) log.warn({ id, blocked: r.blocked.map((b) => b.code) }, "scheduled campaign failed its checklist; returned to draft");
    queued += r.queued;
  }
  return queued;
}
