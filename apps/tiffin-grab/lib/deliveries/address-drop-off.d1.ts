import { ValidationError } from "@foundry/commons";
import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { DropOffValue } from "@/lib/catalog/drop-off";

export type ResolvedDropOff = { tagId: string | null; strategyIds: string[] };

/**
 * The customer's pick, checked: a retired or unknown tag or strategy is refused, as is a strategy outside the picked tag or two from one
 * connected set. No tag given = the strategies' own tag. Ids are the public ids now, so nothing is translated.
 */
export async function resolveDropOff(db: Db, value: DropOffValue | null | undefined): Promise<ResolvedDropOff> {
  const tag: unknown = value?.tagId ?? null;
  const picks: unknown = value?.strategyIds ?? [];
  if ((tag !== null && typeof tag !== "string") || !Array.isArray(picks) || picks.some((p) => typeof p !== "string")) throw new ValidationError("Invalid drop-off options");
  const ids = [...new Set(picks as string[])];
  let tagId: string | null = null;
  if (tag) {
    const [row] = await db.select({ id: s.deliveryStrategyGroups.id }).from(s.deliveryStrategyGroups).where(and(eq(s.deliveryStrategyGroups.id, tag as string), eq(s.deliveryStrategyGroups.active, true))).limit(1);
    if (!row) throw new ValidationError("That place type isn't available");
    tagId = row.id;
  }
  if (ids.length === 0) return { tagId, strategyIds: [] };
  const rows = await db.select({ id: s.deliveryStrategies.id, groupId: s.deliveryStrategies.groupId, connectionId: s.deliveryStrategies.connectionId })
    .from(s.deliveryStrategies).innerJoin(s.deliveryStrategyGroups, eq(s.deliveryStrategyGroups.id, s.deliveryStrategies.groupId))
    .where(and(inArray(s.deliveryStrategies.id, ids), eq(s.deliveryStrategies.active, true), eq(s.deliveryStrategyGroups.active, true)));
  if (rows.length !== ids.length) throw new ValidationError("That delivery strategy isn't available");
  tagId ??= rows[0]!.groupId;
  if (rows.some((r) => r.groupId !== tagId)) throw new ValidationError("Delivery strategies must all be for the chosen place");
  const sets = rows.flatMap((r) => (r.connectionId == null ? [] : [r.connectionId]));
  if (new Set(sets).size !== sets.length) throw new ValidationError("Pick only one strategy from each connected set");
  return { tagId, strategyIds: ids };
}

/** The statement that saves a drop-off onto a saved address, for a caller that sends it in its own commit. */
export const addressDropOffQuery = (db: Db, userId: string, addressId: string, r: ResolvedDropOff, now = Date.now()) =>
  db.update(s.customerAddresses).set({ deliveryTagId: r.tagId, deliveryStrategyIds: r.strategyIds, updatedAt: now }).where(and(eq(s.customerAddresses.id, addressId), eq(s.customerAddresses.userId, userId)));

export async function setAddressDropOff(db: Db, userId: string, addressId: string, value: DropOffValue | null | undefined): Promise<void> {
  await addressDropOffQuery(db, userId, addressId, await resolveDropOff(db, value));
}
