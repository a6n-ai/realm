import { and, eq, sql } from "drizzle-orm";
import type { AudienceDef } from "@relay/engine";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";

type Segment = NonNullable<AudienceDef["segment"]>;

/** Orders with no owner do not participate. Order totals are integer cents on D1, so the dollar threshold is scaled. */
export async function resolveSegment(db: Db, segment: Segment): Promise<string[]> {
  const having = [];
  if (segment.minOrderCount) having.push(sql`count(*) >= ${segment.minOrderCount}`);
  if (segment.minTotalSpend) having.push(sql`sum(${s.orders.total}) >= ${Math.round(segment.minTotalSpend * 100)}`);
  if (segment.lastOrderAfter) having.push(sql`max(${s.orders.createdAt}) >= ${segment.lastOrderAfter}`);
  if (segment.lastOrderBefore) having.push(sql`max(${s.orders.createdAt}) <= ${segment.lastOrderBefore}`);

  // requireVerifiedPhone (marketing SMS) filters here: at send time the outbox row would already exist.
  const filters = [sql`${s.orders.userId} is not null`];
  if (segment.requireVerifiedPhone) filters.push(eq(s.users.phoneVerified, true));

  const rows = await db
    .select({ userId: s.orders.userId })
    .from(s.orders)
    .innerJoin(s.users, eq(s.users.id, s.orders.userId))
    .where(and(...filters))
    .groupBy(s.orders.userId)
    .having(having.length ? and(...having) : sql`1 = 1`);

  return rows.map((r) => r.userId as string);
}
