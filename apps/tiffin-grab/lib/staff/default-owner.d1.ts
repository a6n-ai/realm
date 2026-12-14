import { and, asc, desc, eq, inArray, isNull, ne, notExists, notInArray, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { STAFF_ROLES } from "@/lib/roles";
import { pickAssignee, type LeadAssignmentConfig, type OwnerEntity, type PoolMember, type Strategy } from "./assignment";

const BRAND_CLIENT_CODE = "TG";
const CURSOR_KEY = { order: "orders", ticket: "tickets" } as const;
const ASSIGNMENT_DEFAULT: LeadAssignmentConfig = { strategy: "round_robin", perSource: {}, cursor: {} };

// "creator" is legacy: staff creators always own their records now, so for everything else it means round robin.
const noCreator = (x: Strategy | undefined): Strategy | undefined => (x === "creator" ? "round_robin" : x);

export async function getLeadAssignmentD1(db: Db): Promise<LeadAssignmentConfig> {
  const [row] = await db.select({ la: s.app.leadAssignment }).from(s.app).limit(1);
  const c = { ...ASSIGNMENT_DEFAULT, ...((row?.la as Partial<LeadAssignmentConfig> | null) ?? {}) };
  return {
    ...c,
    strategy: noCreator(c.strategy) ?? "round_robin",
    perSource: Object.fromEntries(Object.entries(c.perSource ?? {}).map(([k, v]) => [k, noCreator(v) ?? "round_robin"])),
    ...(c.orders ? { orders: { ...c.orders, strategy: noCreator(c.orders.strategy) ?? "round_robin" } } : {}),
    ...(c.tickets ? { tickets: { ...c.tickets, strategy: noCreator(c.tickets.strategy) ?? "round_robin" } } : {}),
  };
}

/** The client everything is filed under: the flagged default, else the brand client, else the oldest. */
async function defaultOrgId(db: Db): Promise<string | null> {
  const [row] = await db.select({ id: s.organization.id }).from(s.organization)
    .orderBy(desc(s.organization.isDefaultLocation), sql`${s.organization.clientCode} IS NOT ${BRAND_CLIENT_CODE}`, asc(s.organization.createdAt)).limit(1);
  return row?.id ?? null;
}

/** Staff of the default client: its members, and anyone no other client has added or invited. */
async function inDefaultClient(db: Db): Promise<SQL | undefined> {
  const main = await defaultOrgId(db);
  if (!main) return undefined;
  const membersHere = db.select({ id: s.member.userId }).from(s.member).where(eq(s.member.organizationId, main));
  const membersElsewhere = db.select({ id: s.member.userId }).from(s.member).where(ne(s.member.organizationId, main));
  const invitedElsewhere = db.select({ id: s.invitation.id }).from(s.invitation)
    .where(and(eq(s.invitation.email, s.users.email), ne(s.invitation.organizationId, main), eq(s.invitation.status, "pending")));
  return or(inArray(s.users.id, membersHere), and(notInArray(s.users.id, membersElsewhere), notExists(invitedElsewhere)));
}

const activeStaff = () => and(inArray(s.users.role, STAFF_ROLES), eq(s.users.isSystem, false), eq(s.users.status, "active"));

async function poolFor(db: Db, entity: OwnerEntity): Promise<PoolMember[]> {
  const rows = await db.select({ id: s.users.id, publicId: s.users.id, weight: s.ownerPool.weight }).from(s.ownerPool)
    .innerJoin(s.users, eq(s.ownerPool.userId, s.users.id))
    .where(and(eq(s.ownerPool.entity, entity), isNull(s.ownerPool.sourceId), await inDefaultClient(db)));
  return rows as unknown as PoolMember[];
}

/**
 * Owner for a new order or ticket that has no owner of its own. Staff acting owns it; anything else comes from that entity's pool
 * using its strategy, then (orders only) the default inquiry pool, then all active staff. Null only when there is no staff at all.
 * The rotation cursor is a read-then-write: two checkouts at once can pick the same owner, which a soft rotation allows.
 * `roll` is the random draw for the percentage strategy.
 */
export async function defaultOwnerD1(db: Db, actorUserId: string | null, entity: "order" | "ticket", roll = Math.random()): Promise<string | null> {
  if (actorUserId != null) {
    const [u] = await db.select({ id: s.users.id }).from(s.users).where(and(eq(s.users.id, actorUserId), activeStaff())).limit(1);
    if (u) return actorUserId;
  }
  let pool = await poolFor(db, entity);
  if (!pool.length && entity === "order") pool = await poolFor(db, "inquiry");
  if (!pool.length) {
    pool = (await db.select({ id: s.users.id, publicId: s.users.id, weight: sql<number>`1` }).from(s.users).where(and(activeStaff(), await inDefaultClient(db)))) as unknown as PoolMember[];
  }
  if (!pool.length) return null;
  const cfg = await getLeadAssignmentD1(db);
  const cursorKey = CURSOR_KEY[entity];
  const strategy = (entity === "order" ? cfg.orders : cfg.tickets)?.strategy;
  const { chosen, cursorPublicId } = pickAssignee(strategy === "percentage" ? "percentage" : "round_robin", pool, cfg, cursorKey, roll);
  if (chosen && cursorPublicId && strategy !== "percentage") {
    const leadAssignment = { ...cfg, cursor: { ...cfg.cursor, [cursorKey]: cursorPublicId } };
    // The app row is created by the first save, so a fresh database may not have one yet.
    const saved = await db.update(s.app).set({ leadAssignment } as never).returning({ id: s.app.id });
    if (!saved.length) await db.insert(s.app).values({ leadAssignment } as never);
  }
  return (chosen?.id as unknown as string | undefined) ?? null;
}
