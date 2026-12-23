import { and, eq, isNull } from "drizzle-orm";
import { ValidationError } from "@foundry/commons";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { commit } from "@/lib/menu/batch.d1";
import type { OwnerEntity } from "./assignment";

/**
 * Replace-all: the whole (entity, source) pool is deleted and the wanted members are written back in one batch, so a pool is never half
 * written. A null source is the default pool. Small N, admin-triggered.
 */
export async function setMembership(db: Db, entity: OwnerEntity, sourceId: string | null, members: { userId: string; weight: number }[]): Promise<void> {
  const where = and(eq(s.ownerPool.entity, entity), sourceId == null ? isNull(s.ownerPool.sourceId) : eq(s.ownerPool.sourceId, sourceId));
  const stmts = [
    db.delete(s.ownerPool).where(where),
    ...members.map((m) => db.insert(s.ownerPool).values({ entity, userId: m.userId, sourceId, weight: m.weight } as never)),
  ];
  await commit(db, stmts, () => new ValidationError("The owner pool could not be saved. Try again."));
}
