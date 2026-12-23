import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { optimoRouteConfigSchema } from "@/lib/optimoroute/config.schema";
import { getIntegrationsConfig } from "@/lib/payments/integrations-config.d1";
import { getLeadAssignmentD1 } from "@/lib/settings/config.d1";
import { STAFF_ROLES } from "@/lib/roles";
/** Settings page readers with the same names and arguments as the Postgres modules, bound to the Worker's D1 database. */
export const getLeadAssignment = () => getLeadAssignmentD1(db);
export const getOptimoRouteConfig = async () => optimoRouteConfigSchema.parse(((await getIntegrationsConfig(db)) as Record<string, unknown>).optimoroute ?? {});
export const activeStaff = () =>
  db.select({ userId: s.users.id, publicId: s.users.id, name: s.users.name }).from(s.users).where(and(inArray(s.users.role, STAFF_ROLES), eq(s.users.isSystem, false), eq(s.users.status, "active")));
export const inboundLeadSources = () => db.select({ key: s.leadSources.key, label: s.leadSources.label }).from(s.leadSources).where(and(eq(s.leadSources.active, true), eq(s.leadSources.isInbound, true)));
export const leadSourcesWithSubs = async () => {
  const [srcRows, subRows] = await Promise.all([
    db.select({ id: s.leadSources.id, publicId: s.leadSources.id, key: s.leadSources.key, label: s.leadSources.label, isInbound: s.leadSources.isInbound, active: s.leadSources.active }).from(s.leadSources).orderBy(asc(s.leadSources.label)),
    db.select({ publicId: s.leadSubsources.id, sourceId: s.leadSubsources.sourceId, key: s.leadSubsources.key, label: s.leadSubsources.label, active: s.leadSubsources.active }).from(s.leadSubsources).orderBy(asc(s.leadSubsources.label)),
  ]);
  return { srcRows, subRows };
};
/** The pool for one kind of work: who is in it, for which source (null key is the default pool), at what weight. */
export const listConfig = (entity: "inquiry" | "order" | "ticket") =>
  db
    .select({ userPublicId: s.users.id, userName: s.users.name, sourceId: s.ownerPool.sourceId, sourceKey: s.leadSources.key, weight: s.ownerPool.weight })
    .from(s.ownerPool)
    .innerJoin(s.users, eq(s.ownerPool.userId, s.users.id))
    .leftJoin(s.leadSources, eq(s.ownerPool.sourceId, s.leadSources.id))
    .where(eq(s.ownerPool.entity, entity));
