import type { DeliveryChargeRuleDto, DeliveryChargeRuleInput, DeliveryStrategyGroupInput, DeliveryTypeInput, ZoneInput } from "@foundry/delivery";
import { NotFoundError, ValidationError } from "@foundry/commons";
import { makePublicId } from "@foundry/database";
import { and, asc, eq, isNull, sql, type AnyColumn } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { storeOriginD1 } from "@/lib/catalog/zone-match.d1";
import { commit, guard, type AuditHook } from "@/lib/menu/batch.d1";

export type { DeliveryChargeRuleDto, DeliveryChargeRuleInput, DeliveryStrategyGroupInput, DeliveryTypeInput, ZoneInput };

export type DeliveryDeps = {
  geocodeZone?: (name: string) => Promise<{ lat: number; lng: number } | null>;
  actorId?: string | null;
  audit?: AuditHook;
  now?: () => number;
};

const referenced = async (checks: Promise<unknown[]>[]) => (await Promise.all(checks)).some((rows) => rows.length > 0);
const orgWhere = (col: AnyColumn, orgId?: string | null) =>
  orgId ? eq(col, orgId) : isNull(col);

const hasJsonId = (col: string, id: string) => sql`exists (select 1 from json_each(${sql.raw(col)}) where value = ${id})`;

/** True if any order, user, delivery or saved address still points at strategy `id`. */
export function isStrategyInUse(db: Db, id: string): Promise<boolean> {
  return referenced([
    db.select({ id: s.orders.id }).from(s.orders).where(sql`(${s.orders.deliveryStrategyId} = ${id} or ${hasJsonId("orders.delivery_strategy_ids", id)})`).limit(1),
    db.select({ id: s.users.id }).from(s.users).where(eq(s.users.deliveryStrategyId, id)).limit(1),
    db.select({ id: s.deliveries.id }).from(s.deliveries).where(sql`(${s.deliveries.deliveryStrategyId} = ${id} or ${hasJsonId("deliveries.delivery_strategy_ids", id)})`).limit(1),
    db.select({ id: s.customerAddresses.id }).from(s.customerAddresses).where(sql`(${s.customerAddresses.deliveryStrategyId} = ${id} or ${hasJsonId("customer_addresses.delivery_strategy_ids", id)})`).limit(1),
  ]);
}

/** True if any order, delivery or saved address still points at place-type tag `id`. */
export function isTagInUse(db: Db, id: string): Promise<boolean> {
  return referenced([
    db.select({ id: s.orders.id }).from(s.orders).where(eq(s.orders.deliveryTagId, id)).limit(1),
    db.select({ id: s.deliveries.id }).from(s.deliveries).where(eq(s.deliveries.deliveryTagId, id)).limit(1),
    db.select({ id: s.customerAddresses.id }).from(s.customerAddresses).where(eq(s.customerAddresses.deliveryTagId, id)).limit(1),
  ]);
}

/** True if any order or user still points at address tag `id`. */
export function isAddressTagInUse(db: Db, id: string): Promise<boolean> {
  return referenced([
    db.select({ id: s.orders.id }).from(s.orders).where(eq(s.orders.addressTagId, id)).limit(1),
    db.select({ id: s.users.id }).from(s.users).where(eq(s.users.addressTagId, id)).limit(1),
  ]);
}

const newConfigId = makePublicId("dcc");
const newZoneTypeId = makePublicId("dzt");
const newConnId = makePublicId("dcn");

async function upsertChargeConfig(
  db: Db,
  orgId: string | null,
  patch: Partial<typeof s.deliveryChargeConfigs.$inferInsert>,
  deps: DeliveryDeps,
) {
  const now = deps.now?.() ?? Date.now();
  const [existing] = await db.select({ id: s.deliveryChargeConfigs.id }).from(s.deliveryChargeConfigs)
    .where(orgWhere(s.deliveryChargeConfigs.organizationId, orgId)).limit(1);
  if (existing) {
    await db.update(s.deliveryChargeConfigs).set({ ...patch, updatedAt: now, updatedBy: deps.actorId ?? null } as never)
      .where(eq(s.deliveryChargeConfigs.id, existing.id));
    return existing.id;
  }
  const id = newConfigId();
  await db.insert(s.deliveryChargeConfigs).values({
    id,
    organizationId: orgId,
    baseCharge: "0.00",
    ...patch,
    createdAt: now,
    updatedAt: now,
    createdBy: deps.actorId ?? null,
    updatedBy: deps.actorId ?? null,
  } as never);
  return id;
}

/** D1 delivery service: org-scoped zones, types, charges, strategy groups and store origin. */
export function createDeliveryServiceD1(db: Db, deps: DeliveryDeps = {}) {
  const now = () => deps.now?.() ?? Date.now();

  return {
    isStrategyInUse: (id: string) => isStrategyInUse(db, id),
    isTagInUse: (id: string) => isTagInUse(db, id),
    isAddressTagInUse: (id: string) => isAddressTagInUse(db, id),

    getStoreOrigin: (orgId?: string | null) => storeOriginD1(db, orgId ?? null),

    async saveStoreOrigin(lat: number, lng: number, orgId: string | null = null) {
      if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
        throw new ValidationError("Invalid store coordinates");
      }
      await upsertChargeConfig(db, orgId, { storeLat: lat.toFixed(6), storeLng: lng.toFixed(6) }, deps);
      return { lat, lng };
    },

    async getBaseDeliveryCharge(orgId: string | null = null): Promise<number> {
      const [row] = await db.select({ baseCharge: s.deliveryChargeConfigs.baseCharge }).from(s.deliveryChargeConfigs)
        .where(orgWhere(s.deliveryChargeConfigs.organizationId, orgId)).limit(1);
      return row ? Number(row.baseCharge) : 0;
    },

    async updateBaseDeliveryCharge(amount: number, orgId: string | null = null): Promise<number> {
      if (!Number.isFinite(amount) || amount < 0) throw new ValidationError("Base delivery charge must be 0 or more");
      const id = await upsertChargeConfig(db, orgId, { baseCharge: amount.toFixed(2) }, deps);
      await deps.audit?.({ entity: "delivery_charge_configs", entityPublicId: id, operation: "update", changes: { baseCharge: amount.toFixed(2) } });
      return Number(amount.toFixed(2));
    },

    async listZones(opts: { includeInactive?: boolean; orgId?: string | null } = {}) {
      const zones = await db.select().from(s.deliveryZones)
        .where(and(orgWhere(s.deliveryZones.organizationId, opts.orgId), opts.includeInactive ? undefined : eq(s.deliveryZones.active, true)))
        .orderBy(asc(s.deliveryZones.name));
      if (!zones.length) return [];
      const zoneIdsJson = JSON.stringify(zones.map((z) => z.id));
      const links = await db
        .select({ zoneId: s.deliveryZoneTypes.zoneId, typeId: s.deliveryTypes.id, key: s.deliveryTypes.key, label: s.deliveryTypes.label })
        .from(s.deliveryZoneTypes)
        .innerJoin(s.deliveryTypes, eq(s.deliveryTypes.id, s.deliveryZoneTypes.typeId))
        .where(sql`${s.deliveryZoneTypes.zoneId} in (select value from json_each(${zoneIdsJson}))`);
      const byZone = new Map<string, { publicId: string; key: string; label: string }[]>();
      for (const l of links) {
        const list = byZone.get(l.zoneId) ?? [];
        list.push({ publicId: l.typeId, key: l.key, label: l.label });
        byZone.set(l.zoneId, list);
      }
      return zones.map((z) => ({
        ...z,
        publicId: z.id,
        radiusKm: z.radiusKm == null ? null : Number(z.radiusKm),
        lat: z.lat == null ? null : Number(z.lat),
        lng: z.lng == null ? null : Number(z.lng),
        types: byZone.get(z.id) ?? [],
      }));
    },

    async retireZone(publicId: string, orgId: string | null = null) {
      const [z] = await db.select({ id: s.deliveryZones.id }).from(s.deliveryZones)
        .where(and(eq(s.deliveryZones.id, publicId), orgWhere(s.deliveryZones.organizationId, orgId))).limit(1);
      if (!z) throw new NotFoundError("Zone not found");
      await db.update(s.deliveryZones).set({ active: false, updatedAt: now(), updatedBy: deps.actorId ?? null }).where(eq(s.deliveryZones.id, z.id));
      await deps.audit?.({ entity: "delivery_zones", entityPublicId: z.id, operation: "delete", changes: { active: false } });
    },

    async setZoneTypes(zonePublicId: string, typePublicIds: string[], orgId: string | null = null) {
      const [z] = await db.select({ id: s.deliveryZones.id }).from(s.deliveryZones)
        .where(and(eq(s.deliveryZones.id, zonePublicId), orgWhere(s.deliveryZones.organizationId, orgId))).limit(1);
      if (!z) throw new NotFoundError("Zone not found");
      const uniqueTypes = [...new Set(typePublicIds)];
      if (uniqueTypes.length) {
        const valid = await db.select({ id: s.deliveryTypes.id }).from(s.deliveryTypes)
          .where(and(orgWhere(s.deliveryTypes.organizationId, orgId), sql`${s.deliveryTypes.id} in (select value from json_each(${JSON.stringify(uniqueTypes)}))`));
        if (valid.length !== uniqueTypes.length) throw new ValidationError("Unknown delivery type");
      }
      const at = now();
      await commit(db, [
        guard("EXISTS (SELECT 1 FROM delivery_zones WHERE id = ?)", [z.id]),
        db.delete(s.deliveryZoneTypes).where(eq(s.deliveryZoneTypes.zoneId, z.id)),
        ...uniqueTypes.map((typeId) => db.insert(s.deliveryZoneTypes).values({
          id: newZoneTypeId(), zoneId: z.id, typeId, createdAt: at, updatedAt: at, createdBy: deps.actorId ?? null, updatedBy: deps.actorId ?? null,
        } as never)),
      ], () => new NotFoundError("Zone not found"));
    },

    async listTypes(opts: { includeInactive?: boolean; orgId?: string | null } = {}) {
      const rows = await db.select().from(s.deliveryTypes)
        .where(and(orgWhere(s.deliveryTypes.organizationId, opts.orgId), opts.includeInactive ? undefined : eq(s.deliveryTypes.active, true)))
        .orderBy(asc(s.deliveryTypes.sortOrder), asc(s.deliveryTypes.label));
      return rows.map((r) => ({ ...r, publicId: r.id }));
    },

    async retireType(publicId: string, orgId: string | null = null) {
      const [t] = await db.select({ id: s.deliveryTypes.id }).from(s.deliveryTypes)
        .where(and(eq(s.deliveryTypes.id, publicId), orgWhere(s.deliveryTypes.organizationId, orgId))).limit(1);
      if (!t) throw new NotFoundError("Delivery type not found");
      await db.update(s.deliveryTypes).set({ active: false, updatedAt: now(), updatedBy: deps.actorId ?? null }).where(eq(s.deliveryTypes.id, t.id));
      await deps.audit?.({ entity: "delivery_types", entityPublicId: t.id, operation: "delete", changes: { active: false } });
    },

    async listDeliveryStrategies(opts: { includeInactive?: boolean; orgId?: string | null } = {}): Promise<DeliveryChargeRuleDto[]> {
      const rows = await db.select().from(s.deliveryStrategies)
        .where(and(orgWhere(s.deliveryStrategies.organizationId, opts.orgId), opts.includeInactive ? undefined : eq(s.deliveryStrategies.active, true)))
        .orderBy(asc(s.deliveryStrategies.sortOrder), asc(s.deliveryStrategies.name));
      return rows.map((r) => ({
        publicId: r.id,
        name: r.name,
        description: r.description,
        chargeType: r.chargeType,
        chargeValue: Number(r.chargeValue),
        active: r.active,
        sortOrder: r.sortOrder,
        groupPublicId: r.groupId,
        connectionPublicId: r.connectionId,
        chargeBasis: r.chargeBasis,
      })) as unknown as DeliveryChargeRuleDto[];
    },

    async listDeliveryStrategyGroups(opts: { includeInactive?: boolean; orgId?: string | null } = {}) {
      const rows = await db.select().from(s.deliveryStrategyGroups)
        .where(and(orgWhere(s.deliveryStrategyGroups.organizationId, opts.orgId), opts.includeInactive ? undefined : eq(s.deliveryStrategyGroups.active, true)))
        .orderBy(asc(s.deliveryStrategyGroups.sortOrder), asc(s.deliveryStrategyGroups.name));
      return rows.map((r) => ({ ...r, publicId: r.id }));
    },

    async deleteDeliveryStrategy(id: string, orgId: string | null = null) {
      const [row] = await db.select({ id: s.deliveryStrategies.id }).from(s.deliveryStrategies)
        .where(and(eq(s.deliveryStrategies.id, id), orgWhere(s.deliveryStrategies.organizationId, orgId))).limit(1);
      if (!row) throw new NotFoundError("Delivery strategy not found");
      if (await isStrategyInUse(db, id)) {
        await db.update(s.deliveryStrategies).set({ active: false, updatedAt: now(), updatedBy: deps.actorId ?? null }).where(eq(s.deliveryStrategies.id, id));
        return { retired: true };
      }
      await db.delete(s.deliveryStrategies).where(eq(s.deliveryStrategies.id, id));
      return { retired: false };
    },

    async deleteDeliveryStrategyGroup(id: string, orgId: string | null = null) {
      const [row] = await db.select({ id: s.deliveryStrategyGroups.id }).from(s.deliveryStrategyGroups)
        .where(and(eq(s.deliveryStrategyGroups.id, id), orgWhere(s.deliveryStrategyGroups.organizationId, orgId))).limit(1);
      if (!row) throw new NotFoundError("Delivery strategy group not found");
      if (await isTagInUse(db, id)) {
        await db.update(s.deliveryStrategyGroups).set({ active: false, updatedAt: now(), updatedBy: deps.actorId ?? null }).where(eq(s.deliveryStrategyGroups.id, id));
        return { retired: true };
      }
      await db.delete(s.deliveryStrategyGroups).where(eq(s.deliveryStrategyGroups.id, id));
      return { retired: false };
    },

    async deleteAddressTag(id: string, orgId: string | null = null) {
      const [row] = await db.select({ id: s.addressTags.id }).from(s.addressTags)
        .where(and(eq(s.addressTags.id, id), orgWhere(s.addressTags.organizationId, orgId))).limit(1);
      if (!row) throw new NotFoundError("Address tag not found");
      if (await isAddressTagInUse(db, id)) {
        await db.update(s.addressTags).set({ active: false, updatedAt: now(), updatedBy: deps.actorId ?? null }).where(eq(s.addressTags.id, id));
        return { retired: true };
      }
      await db.delete(s.addressTags).where(eq(s.addressTags.id, id));
      return { retired: false };
    },

    async connectDeliveryStrategy(id: string, connectedTo: string[], orgId: string | null = null) {
      const [base] = await db.select().from(s.deliveryStrategies)
        .where(and(eq(s.deliveryStrategies.id, id), orgWhere(s.deliveryStrategies.organizationId, orgId))).limit(1);
      if (!base) throw new NotFoundError("Delivery strategy not found");
      if (!base.groupId) throw new ValidationError("Strategy has no group");
      const targets = [...new Set([id, ...connectedTo])];
      const at = now();
      if (targets.length <= 1) {
        await db.update(s.deliveryStrategies).set({ connectionId: null, updatedAt: at, updatedBy: deps.actorId ?? null }).where(eq(s.deliveryStrategies.id, id));
        return null;
      }
      // Only strategies of this client and this group can be joined: a caller-supplied id never reaches another client's row.
      const scopedTargets = and(
        orgWhere(s.deliveryStrategies.organizationId, orgId),
        eq(s.deliveryStrategies.groupId, base.groupId),
        sql`${s.deliveryStrategies.id} in (select value from json_each(${JSON.stringify(targets)}))`,
      );
      const found = await db.select({ id: s.deliveryStrategies.id }).from(s.deliveryStrategies).where(scopedTargets);
      if (found.length !== targets.length) throw new NotFoundError("Delivery strategy not found");
      const connId = base.connectionId ?? newConnId();
      await commit(db, [
        orgId
          ? guard("(SELECT count(*) FROM delivery_strategies WHERE group_id = ?1 AND organization_id = ?2 AND id IN (SELECT value FROM json_each(?3))) = ?4", [base.groupId, orgId, JSON.stringify(targets), targets.length])
          : guard("(SELECT count(*) FROM delivery_strategies WHERE group_id = ?1 AND organization_id IS NULL AND id IN (SELECT value FROM json_each(?2))) = ?3", [base.groupId, JSON.stringify(targets), targets.length]),
        ...(base.connectionId
          ? []
          : [db.insert(s.deliveryStrategyConnections).values({
              id: connId, name: base.name, groupId: base.groupId, organizationId: orgId, sortOrder: 0, createdAt: at, updatedAt: at, createdBy: deps.actorId ?? null, updatedBy: deps.actorId ?? null,
            } as never)]),
        db.update(s.deliveryStrategies).set({ connectionId: connId, updatedAt: at, updatedBy: deps.actorId ?? null })
          .where(scopedTargets),
      ], () => new NotFoundError("Delivery strategy not found"));
      return connId;
    },

    // Save methods whose exact @foundry/delivery input contracts live in node_modules/@foundry/delivery (unreadable here).
    async saveZone(_input: ZoneInput, _orgId: string | null = null): Promise<never> {
      throw new Error("not ported: saveZone (requires @foundry/delivery ZoneInput contract)");
    },
    async saveType(_input: DeliveryTypeInput, _orgId: string | null = null): Promise<never> {
      throw new Error("not ported: saveType (requires @foundry/delivery DeliveryTypeInput contract)");
    },
    async saveDeliveryStrategy(_input: DeliveryChargeRuleInput, _orgId: string | null = null): Promise<never> {
      throw new Error("not ported: saveDeliveryStrategy (requires @foundry/delivery DeliveryChargeRuleInput contract)");
    },
    async saveDeliveryStrategyGroup(_input: DeliveryStrategyGroupInput, _orgId: string | null = null): Promise<never> {
      throw new Error("not ported: saveDeliveryStrategyGroup (requires @foundry/delivery DeliveryStrategyGroupInput contract)");
    },
    async saveAddressTag(_input: DeliveryChargeRuleInput, _orgId: string | null = null): Promise<never> {
      throw new Error("not ported: saveAddressTag (requires @foundry/delivery DeliveryChargeRuleInput contract)");
    },
  };
}
