import { and, eq, gt, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { customerVisible } from "@/lib/tenant/customer-scope.d1";
import { noVisibleOrgs, orgScope, type Visible } from "@/lib/tenant/org-scope.d1";

export type Section = "tickets" | "inquiries" | "customers" | "payments";
const SECTIONS: Section[] = ["tickets", "inquiries", "customers", "payments"];

async function seenMap(db: Db, userId: string): Promise<Record<Section, number>> {
  const rows = await db
    .select({ section: s.sectionSeen.section, seenAt: s.sectionSeen.seenAt })
    .from(s.sectionSeen)
    .where(eq(s.sectionSeen.userId, userId));
  const map: Record<Section, number> = { tickets: 0, inquiries: 0, customers: 0, payments: 0 };
  for (const r of rows) map[r.section as Section] = r.seenAt;
  return map;
}

const reachableUsers = (visible: Visible) =>
  sql`(${customerVisible(sql`${s.users.id}`, visible)} or (not exists (select 1 from orders uo where uo.user_id = ${s.users.id}) and not exists (select 1 from member um where um.user_id = ${s.users.id})))`;

async function existsAfter(db: Db, visible: Visible, section: Section, since: number): Promise<boolean> {
  const probe = sql<number>`1`;
  if (section === "tickets") {
    const [r] = await db
      .select({ x: probe })
      .from(s.tickets)
      .where(and(orgScope(s.tickets.organizationId, visible), gt(s.tickets.createdAt, since)))
      .limit(1);
    return Boolean(r);
  }
  if (section === "inquiries") {
    const [r] = await db
      .select({ x: probe })
      .from(s.inquiries)
      .where(and(orgScope(s.inquiries.organizationId, visible), gt(s.inquiries.createdAt, since)))
      .limit(1);
    return Boolean(r);
  }
  if (section === "payments") {
    const [r] = await db
      .select({ x: probe })
      .from(s.payments)
      .innerJoin(s.orders, eq(s.orders.id, s.payments.orderId))
      .where(and(orgScope(s.orders.organizationId, visible), eq(s.payments.status, "pending_verification"), gt(s.payments.claimedAt, since)))
      .limit(1);
    return Boolean(r);
  }
  const [r] = await db
    .select({ x: probe })
    .from(s.users)
    .where(and(eq(s.users.role, "user"), reachableUsers(visible), gt(s.users.createdAt, since)))
    .limit(1);
  return Boolean(r);
}

/** Unread-activity dot per sidebar section, scoped to `visible`. Fails closed on empty `visible` or null `userId`. */
export async function newActivity(db: Db, userId: string | null, visible: Visible): Promise<Record<Section, boolean>> {
  if (userId == null || noVisibleOrgs(visible)) {
    return { tickets: false, inquiries: false, customers: false, payments: false };
  }
  const seen = await seenMap(db, userId);
  const [tickets, inquiries, customers, payments] = await Promise.all([
    existsAfter(db, visible, "tickets", seen.tickets),
    existsAfter(db, visible, "inquiries", seen.inquiries),
    existsAfter(db, visible, "customers", seen.customers),
    existsAfter(db, visible, "payments", seen.payments),
  ]);
  return { tickets, inquiries, customers, payments };
}

export async function markRead(db: Db, userId: string | null, section: Section, now = Date.now()): Promise<void> {
  if (userId == null) return;
  await db
    .insert(s.sectionSeen)
    .values({ userId, section, seenAt: now } as never)
    .onConflictDoUpdate({ target: [s.sectionSeen.userId, s.sectionSeen.section], set: { seenAt: now } });
}

export async function markAllRead(db: Db, userId: string | null, now = Date.now()): Promise<void> {
  if (userId == null) return;
  await db
    .insert(s.sectionSeen)
    .values(SECTIONS.map((section) => ({ userId, section, seenAt: now })) as never)
    .onConflictDoUpdate({ target: [s.sectionSeen.userId, s.sectionSeen.section], set: { seenAt: now } });
}
