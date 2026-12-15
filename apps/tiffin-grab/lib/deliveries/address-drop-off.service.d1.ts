import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { DropOffValue } from "@/lib/catalog/drop-off";
import { chunks } from "@/lib/menu/batch.d1";
import type { ResolvedDropOff } from "./address-drop-off.d1";

export { addressDropOffQuery, resolveDropOff, setAddressDropOff, type ResolvedDropOff } from "./address-drop-off.d1";

/** Active ids for the tags and strategies still offered; retired ones drop out. */
export async function toDropOffValues(db: Db, rows: ResolvedDropOff[]): Promise<DropOffValue[]> {
  const tagIds = [...new Set(rows.flatMap((r) => (r.tagId == null ? [] : [r.tagId])))];
  const strategyIds = [...new Set(rows.flatMap((r) => r.strategyIds))];
  const [tags, strategies] = await Promise.all([
    tagIds.length
      ? Promise.all(chunks(tagIds).map((c) =>
          db.select({ id: s.deliveryStrategyGroups.id }).from(s.deliveryStrategyGroups)
            .where(and(inArray(s.deliveryStrategyGroups.id, c), eq(s.deliveryStrategyGroups.active, true))),
        )).then((a) => a.flat())
      : [],
    strategyIds.length
      ? Promise.all(chunks(strategyIds).map((c) =>
          db.select({ id: s.deliveryStrategies.id }).from(s.deliveryStrategies)
            .where(and(inArray(s.deliveryStrategies.id, c), eq(s.deliveryStrategies.active, true))),
        )).then((a) => a.flat())
      : [],
  ]);
  const tag = new Set(tags.map((t) => t.id));
  const strategy = new Set(strategies.map((st) => st.id));
  return rows.map((r) => {
    const tagId = r.tagId != null && tag.has(r.tagId) ? r.tagId : null;
    // A retired place type takes its strategies with it.
    return { tagId, strategyIds: tagId ? r.strategyIds.filter((id) => strategy.has(id)) : [] };
  });
}

/**
 * "Apartment: Lobby, Call on arrival" per row, the dropOffSummary wording, for driver-facing
 * text (labels, OptimoRoute). Retired tags and strategies drop out, as they do for the customer.
 */
export async function dropOffTexts(db: Db, rows: ResolvedDropOff[]): Promise<(string | null)[]> {
  const tagIds = [...new Set(rows.flatMap((r) => (r.tagId == null ? [] : [r.tagId])))];
  const strategyIds = [...new Set(rows.flatMap((r) => r.strategyIds))];
  const [tags, strategies] = await Promise.all([
    tagIds.length
      ? Promise.all(chunks(tagIds).map((c) =>
          db.select({ id: s.deliveryStrategyGroups.id, name: s.deliveryStrategyGroups.name }).from(s.deliveryStrategyGroups)
            .where(and(inArray(s.deliveryStrategyGroups.id, c), eq(s.deliveryStrategyGroups.active, true))),
        )).then((a) => a.flat())
      : [],
    strategyIds.length
      ? Promise.all(chunks(strategyIds).map((c) =>
          db.select({ id: s.deliveryStrategies.id, name: s.deliveryStrategies.name }).from(s.deliveryStrategies)
            .where(and(inArray(s.deliveryStrategies.id, c), eq(s.deliveryStrategies.active, true))),
        )).then((a) => a.flat())
      : [],
  ]);
  const tag = new Map(tags.map((t) => [t.id, t.name]));
  const strategy = new Map(strategies.map((st) => [st.id, st.name]));
  return rows.map((r) => {
    const tagName = r.tagId == null ? undefined : tag.get(r.tagId);
    if (!tagName) return null;
    const names = r.strategyIds.flatMap((id) => strategy.get(id) ?? []);
    return names.length ? `${tagName}: ${names.join(", ")}` : tagName;
  });
}

export async function dropOffsFor(db: Db, addressPublicIds: string[]): Promise<Record<string, DropOffValue>> {
  if (addressPublicIds.length === 0) return {};
  const rows = (await Promise.all(chunks(addressPublicIds).map((c) =>
    db.select({ address: s.customerAddresses.id, tagId: s.customerAddresses.deliveryTagId, strategyIds: s.customerAddresses.deliveryStrategyIds })
      .from(s.customerAddresses)
      .where(inArray(s.customerAddresses.id, c)),
  ))).flat();
  const values = await toDropOffValues(db, rows);
  return Object.fromEntries(rows.flatMap((r, i) => (values[i]!.tagId ? [[r.address, values[i]!]] : [])));
}
