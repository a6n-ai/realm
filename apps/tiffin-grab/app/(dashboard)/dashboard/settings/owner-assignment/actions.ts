"use server";

import { eq } from "drizzle-orm";
import { db } from "@/db/d1/client";
import { leadSources } from "@/db/d1/schema";
import { staffAction } from "@/lib/actions/staff-action.d1";
import type { ActionResult } from "@/lib/actions/action-result";
import { setMembership as setMembershipD1 } from "@/lib/staff/owner-pool.d1";
import { getLeadAssignmentD1, setLeadAssignmentD1 } from "@/lib/settings/config.d1";
import { currentUserId } from "@/lib/services/session-user.d1";
import type { OwnerEntity, Strategy } from "@/lib/staff/assignment";

const OPTS = { guard: { settings: ["write"] }, revalidate: ["/dashboard/settings/owner-assignment"] } as const;

// sourceKey only applies to inquiries; orders and tickets have one pool each.
export async function saveMembership(
  entity: OwnerEntity,
  sourceKey: string | null,
  members: { userId: string; weight: number }[],
): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    let sourceId: string | null = null;
    if (entity === "inquiry" && sourceKey) {
      const [s] = await db.select({ id: leadSources.id }).from(leadSources).where(eq(leadSources.key, sourceKey)).limit(1);
      sourceId = s?.id ?? null;
    }
    await setMembershipD1(db, entity, sourceId, members.map((m) => ({ userId: m.userId, weight: m.weight })));
  });
}

export async function saveStrategy(strategy: Strategy, perSource: Record<string, Strategy>): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    const cfg = await getLeadAssignmentD1(db);
    await setLeadAssignmentD1(db, { ...cfg, strategy, perSource }, await currentUserId());
  });
}

export async function saveEntityStrategy(entity: "order" | "ticket", strategy: Strategy): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    const cfg = await getLeadAssignmentD1(db);
    await setLeadAssignmentD1(db, { ...cfg, [entity === "order" ? "orders" : "tickets"]: { strategy } }, await currentUserId());
  });
}
