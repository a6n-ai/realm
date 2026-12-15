import {
  clampRadiusKm,
  normalizePostal,
  type DeliveryChargeRuleDto,
  type DeliveryChargeRuleInput,
  type DeliveryStrategyGroupInput,
  type DeliveryTypeInput,
  type ZoneInput,
} from "@foundry/delivery";
import { NotFoundError, ValidationError } from "@foundry/commons";
import { makePublicId } from "@foundry/database";
import { and, asc, eq, isNull, ne, or, sql, type AnyColumn } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { storeOriginD1 } from "@/lib/catalog/zone-match.d1";
import { commit, guard, type AuditHook, type Stmt } from "@/lib/menu/batch.d1";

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

const orgVisible = (col: AnyColumn, orgId?: string | null) =>
  orgId ? or(eq(col, orgId), isNull(col)) : isNull(col);

const ownedGuard = (table: string, id: string, orgId: string | null) =>
  orgId
    ? guard(`EXISTS (SELECT 1 FROM ${table} WHERE id = ? AND organization_id = ?)`, [id, orgId])
    : guard(`EXISTS (SELECT 1 FROM ${table} WHERE id = ? AND organization_id IS NULL)`, [id]);

const groupVisibleGuard = (groupId: string, orgId: string | null) =>
  orgId
    ? guard("EXISTS (SELECT 1 FROM delivery_strategy_groups WHERE id = ? AND (organization_id = ? OR organization_id IS NULL))", [groupId, orgId])
    : guard("EXISTS (SELECT 1 FROM delivery_strategy_groups WHERE id = ? AND organization_id IS NULL)", [groupId]);

const CHARGE_TYPES = ["none", "fixed", "percent"] as const;
const CHARGE_BASES = ["once", "per_delivery"] as const;
const TYPE_KEY = /^[a-z][a-z0-9_]*$/;

const newConfigId = makePublicId("dcc");
const newZoneId = makePublicId("zon");
const newTypeId = makePublicId("dty");
const newZoneTypeId = makePublicId("dzt");
const newGroupId = makePublicId("dsg");
const newConnId = makePublicId("dcn");
const newStrategyId = makePublicId("dsp");
const newAddressTagId = makePublicId("atg");

function validateRuleInput(input: DeliveryChargeRuleInput, label: string) {
  const name = input.name.trim();
  if (!name) throw new ValidationError(`${label} name is required`);
  if (!CHARGE_TYPES.includes(input.chargeType)) throw new ValidationError("Invalid charge type");
  const chargeValue = input.chargeType === "none" ? 0 : Number(input.chargeValue);
  if (!Number.isFinite(chargeValue) || chargeValue < 0) throw new ValidationError("Charge value cannot be negative");
  if (input.chargeType === "percent" && chargeValue > 100) {
    throw new ValidationError("Percentage charge cannot exceed 100%");
  }
  if (input.chargeBasis && !CHARGE_BASES.includes(input.chargeBasis)) throw new ValidationError("Invalid charge basis");
  return {
    name,
    description: input.description?.trim() || null,
    chargeType: input.chargeType,
    chargeValue: chargeValue.toFixed(2),
    active: input.active ?? true,
  };
}

const toType = (r: typeof s.deliveryTypes.$inferSelect) => ({
  id: r.id,
  publicId: r.id,
  key: r.key,
  label: r.label,
  description: r.description,
  requiresAddress: r.requiresAddress,
  requiresSchedule: r.requiresSchedule,
  minSubtotal: Number(r.minSubtotal),
  discountPct: Number(r.discountPct),
  sortOrder: r.sortOrder,
  active: r.active,
});

const toGroupDto = (g: typeof s.deliveryStrategyGroups.$inferSelect) => ({
  id: g.id,
  name: g.name,
  description: g.description,
  active: g.active,
  sortOrder: g.sortOrder,
});

const toRuleDto = (
  r: typeof s.addressTags.$inferSelect | typeof s.deliveryStrategies.$inferSelect,
  grouped: boolean,
): DeliveryChargeRuleDto =>
  ({
    id: r.id,
    name: r.name,
    description: r.description,
    chargeType: r.chargeType,
    chargeValue: Number(r.chargeValue),
    active: r.active,
    sortOrder: r.sortOrder,
    ...(grouped
      ? {
          groupId: (r as typeof s.deliveryStrategies.$inferSelect).groupId,
          connectionId: (r as typeof s.deliveryStrategies.$inferSelect).connectionId,
          chargeBasis: (r as typeof s.deliveryStrategies.$inferSelect).chargeBasis,
        }
      : {}),
  }) as unknown as DeliveryChargeRuleDto;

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

  async function listZones(opts: { includeInactive?: boolean; orgId?: string | null } = {}) {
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
  }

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

    listZones,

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

    async saveZone(input: ZoneInput, orgId: string | null = null) {
      const name = input.name.trim();
      if (!name) throw new ValidationError("Zone name is required");
      const prefixes = [...new Set((input.postalPrefixes ?? []).map((p) => normalizePostal(p)).filter((p): p is string => Boolean(p)))];
      const isCircle = input.radiusKm != null;
      if (isCircle === prefixes.length > 0) {
        throw new ValidationError("A zone is either a radius circle or a list of postal prefixes");
      }
      if (isCircle && (!Number.isFinite(input.radiusKm) || (input.radiusKm as number) <= 0)) {
        throw new ValidationError("Radius must be greater than 0");
      }
      const existing = input.publicId
        ? (
            await db
              .select({ id: s.deliveryZones.id, lat: s.deliveryZones.lat, lng: s.deliveryZones.lng })
              .from(s.deliveryZones)
              .where(and(eq(s.deliveryZones.id, input.publicId), orgWhere(s.deliveryZones.organizationId, orgId)))
              .limit(1)
          )[0]
        : null;
      if (input.publicId && !existing) throw new NotFoundError("Zone not found");

      let radiusKm: number | null = null;
      if (isCircle) {
        radiusKm = input.active
          ? clampRadiusKm(input.radiusKm as number, (await listZones({ orgId })).map((z) => ({ ...z, publicId: z.id })) as never, input.publicId ?? null)
          : (input.radiusKm as number);
      }
      const values = {
        name,
        radiusKm: radiusKm == null ? null : radiusKm.toFixed(2),
        postalPrefixes: prefixes,
        slotWindow: input.slotWindow?.trim() || null,
        active: input.active,
      };
      const hasPoint = existing?.lat != null && existing?.lng != null;
      const point = !hasPoint && deps.geocodeZone && name ? await deps.geocodeZone(name).catch(() => null) : null;
      const located = point ? { ...values, lat: point.lat.toFixed(6), lng: point.lng.toFixed(6) } : values;
      const at = now();
      const actorId = deps.actorId ?? null;
      const zoneId = existing ? existing.id : newZoneId();

      if (existing) {
        await commit(
          db,
          [
            ownedGuard("delivery_zones", zoneId, orgId),
            db.update(s.deliveryZones).set({ ...located, updatedAt: at, updatedBy: actorId } as never)
              .where(and(eq(s.deliveryZones.id, zoneId), orgWhere(s.deliveryZones.organizationId, orgId))),
          ],
          () => new NotFoundError("Zone not found"),
        );
      } else {
        await commit(
          db,
          [
            ...(orgId ? [guard("EXISTS (SELECT 1 FROM organization WHERE id = ?)", [orgId])] : []),
            db.insert(s.deliveryZones).values({
              id: zoneId,
              ...located,
              organizationId: orgId,
              createdAt: at,
              updatedAt: at,
              createdBy: actorId,
              updatedBy: actorId,
            } as never),
          ],
          () => new NotFoundError("Organization not found"),
        );
      }

      const [row] = await db.select().from(s.deliveryZones).where(eq(s.deliveryZones.id, zoneId)).limit(1);
      const types = existing
        ? (
            await db
              .select({ type: s.deliveryTypes })
              .from(s.deliveryZoneTypes)
              .innerJoin(s.deliveryTypes, eq(s.deliveryTypes.id, s.deliveryZoneTypes.typeId))
              .where(eq(s.deliveryZoneTypes.zoneId, zoneId))
              .orderBy(asc(s.deliveryTypes.sortOrder), asc(s.deliveryTypes.label))
          ).map((l) => toType(l.type))
        : [];
      await deps.audit?.({
        entity: "delivery_zones",
        entityPublicId: row!.id,
        operation: existing ? "update" : "create",
        changes: values,
      });
      return {
        id: row!.id,
        publicId: row!.id,
        name: row!.name,
        radiusKm: row!.radiusKm == null ? null : Number(row!.radiusKm),
        postalPrefixes: row!.postalPrefixes,
        slotWindow: row!.slotWindow,
        active: row!.active,
        lat: row!.lat == null ? null : Number(row!.lat),
        lng: row!.lng == null ? null : Number(row!.lng),
        types,
      };
    },

    async saveType(input: DeliveryTypeInput, orgId: string | null = null) {
      const label = input.label.trim();
      if (!label) throw new ValidationError("Label is required");
      if (!(input.minSubtotal >= 0)) throw new ValidationError("Minimum subtotal must be 0 or more");
      if (!(input.discountPct >= 0 && input.discountPct <= 100)) throw new ValidationError("Discount must be between 0 and 100");
      const values = {
        label,
        description: input.description?.trim() || null,
        requiresAddress: input.requiresAddress,
        requiresSchedule: input.requiresSchedule,
        minSubtotal: input.minSubtotal.toFixed(2),
        discountPct: input.discountPct.toFixed(2),
        sortOrder: Math.trunc(input.sortOrder),
        active: input.active,
      };
      const at = now();
      const actorId = deps.actorId ?? null;

      if (input.publicId) {
        const [existing] = await db
          .select({ id: s.deliveryTypes.id })
          .from(s.deliveryTypes)
          .where(and(eq(s.deliveryTypes.id, input.publicId), orgWhere(s.deliveryTypes.organizationId, orgId)))
          .limit(1);
        if (!existing) throw new NotFoundError("Delivery type not found");
        await commit(
          db,
          [
            ownedGuard("delivery_types", existing.id, orgId),
            db.update(s.deliveryTypes).set({ ...values, updatedAt: at, updatedBy: actorId } as never)
              .where(and(eq(s.deliveryTypes.id, existing.id), orgWhere(s.deliveryTypes.organizationId, orgId))),
          ],
          () => new NotFoundError("Delivery type not found"),
        );
        const [row] = await db.select().from(s.deliveryTypes).where(eq(s.deliveryTypes.id, existing.id)).limit(1);
        await deps.audit?.({ entity: "delivery_types", entityPublicId: row!.id, operation: "update", changes: values });
        return toType(row!);
      }

      if (!TYPE_KEY.test(input.key)) throw new ValidationError("Key: lowercase letters, digits, underscores; starts with a letter");
      const [taken] = await db.select({ id: s.deliveryTypes.id }).from(s.deliveryTypes).where(eq(s.deliveryTypes.key, input.key)).limit(1);
      if (taken) throw new ValidationError(`Key "${input.key}" is already in use`);
      const id = newTypeId();
      await commit(
        db,
        [
          guard("NOT EXISTS (SELECT 1 FROM delivery_types WHERE key = ?)", [input.key]),
          db.insert(s.deliveryTypes).values({
            id,
            ...values,
            key: input.key,
            organizationId: orgId,
            createdAt: at,
            updatedAt: at,
            createdBy: actorId,
            updatedBy: actorId,
          } as never),
        ],
        () => new ValidationError(`Key "${input.key}" is already in use`),
      );
      const [row] = await db.select().from(s.deliveryTypes).where(eq(s.deliveryTypes.id, id)).limit(1);
      await deps.audit?.({ entity: "delivery_types", entityPublicId: row!.id, operation: "create", changes: { ...values, key: input.key } });
      return toType(row!);
    },

    async saveDeliveryStrategy(input: DeliveryChargeRuleInput, orgId: string | null = null): Promise<DeliveryChargeRuleDto> {
      const base = validateRuleInput(input, "Delivery strategy");
      if (!input.groupId) throw new ValidationError("Pick a tag for this strategy");

      const current = input.id
        ? (
            await db
              .select({ id: s.deliveryStrategies.id, groupId: s.deliveryStrategies.groupId, connectionId: s.deliveryStrategies.connectionId })
              .from(s.deliveryStrategies)
              .where(and(eq(s.deliveryStrategies.id, input.id), orgWhere(s.deliveryStrategies.organizationId, orgId)))
              .limit(1)
          )[0]
        : null;
      if (input.id && !current) throw new NotFoundError("Delivery strategy not found");

      const [group] = await db
        .select({ id: s.deliveryStrategyGroups.id })
        .from(s.deliveryStrategyGroups)
        .where(and(eq(s.deliveryStrategyGroups.id, input.groupId), orgVisible(s.deliveryStrategyGroups.organizationId, orgId)))
        .limit(1);
      if (!group) throw new ValidationError("Tag not found");

      const [duplicate] = await db
        .select({ id: s.deliveryStrategies.id })
        .from(s.deliveryStrategies)
        .where(and(
          eq(s.deliveryStrategies.name, base.name),
          eq(s.deliveryStrategies.groupId, group.id),
          input.id ? ne(s.deliveryStrategies.id, input.id) : undefined,
        ))
        .limit(1);
      if (duplicate) throw new ValidationError("A delivery strategy with that name already exists");

      // A strategy moved to another tag leaves its set: sets never span tags.
      const leavesSet = current != null && current.groupId !== group.id;
      const values = {
        ...base,
        groupId: group.id,
        chargeBasis: base.chargeType === "fixed" && input.chargeBasis === "per_delivery" ? ("per_delivery" as const) : ("once" as const),
        ...(leavesSet ? { connectionId: null } : {}),
      };
      const at = now();
      const actorId = deps.actorId ?? null;
      const id = current ? current.id : newStrategyId();

      if (current) {
        const pruneStmts: Stmt[] = leavesSet
          ? [
              {
                sql: "UPDATE delivery_strategies SET connection_id = NULL WHERE connection_id IS NOT NULL AND connection_id IN (SELECT connection_id FROM delivery_strategies WHERE connection_id IS NOT NULL GROUP BY connection_id HAVING count(*) < 2)",
                params: [],
              },
              {
                sql: "DELETE FROM delivery_strategy_connections WHERE id NOT IN (SELECT DISTINCT connection_id FROM delivery_strategies WHERE connection_id IS NOT NULL)",
                params: [],
              },
            ]
          : [];
        await commit(
          db,
          [
            ownedGuard("delivery_strategies", id, orgId),
            groupVisibleGuard(group.id, orgId),
            db.update(s.deliveryStrategies).set({ ...values, updatedAt: at, updatedBy: actorId } as never)
              .where(and(eq(s.deliveryStrategies.id, id), orgWhere(s.deliveryStrategies.organizationId, orgId))),
            ...pruneStmts,
          ],
          () => new NotFoundError("Delivery strategy not found"),
        );
      } else {
        await commit(
          db,
          [
            groupVisibleGuard(group.id, orgId),
            db.insert(s.deliveryStrategies).values({
              id,
              ...values,
              organizationId: orgId,
              createdAt: at,
              updatedAt: at,
              createdBy: actorId,
              updatedBy: actorId,
            } as never),
          ],
          () => new ValidationError("Tag not found"),
        );
      }

      const [row] = await db.select().from(s.deliveryStrategies).where(eq(s.deliveryStrategies.id, id)).limit(1);
      await deps.audit?.({ entity: "delivery_strategies", entityPublicId: row!.id, operation: current ? "update" : "create", changes: values });
      return toRuleDto(row!, true);
    },

    async saveDeliveryStrategyGroup(input: DeliveryStrategyGroupInput, orgId: string | null = null) {
      const name = input.name.trim();
      if (!name) throw new ValidationError("Tag name is required");
      const values = {
        name,
        description: input.description?.trim() || null,
        active: input.active ?? true,
        sortOrder: Math.trunc(input.sortOrder ?? 0),
      };
      const at = now();
      const actorId = deps.actorId ?? null;

      if (input.id) {
        const [existing] = await db
          .select({ id: s.deliveryStrategyGroups.id })
          .from(s.deliveryStrategyGroups)
          .where(and(eq(s.deliveryStrategyGroups.id, input.id), orgWhere(s.deliveryStrategyGroups.organizationId, orgId)))
          .limit(1);
        if (!existing) throw new NotFoundError("Tag not found");
        await commit(
          db,
          [
            ownedGuard("delivery_strategy_groups", existing.id, orgId),
            db.update(s.deliveryStrategyGroups).set({ ...values, updatedAt: at, updatedBy: actorId } as never)
              .where(and(eq(s.deliveryStrategyGroups.id, existing.id), orgWhere(s.deliveryStrategyGroups.organizationId, orgId))),
          ],
          () => new NotFoundError("Tag not found"),
        );
        const [row] = await db.select().from(s.deliveryStrategyGroups).where(eq(s.deliveryStrategyGroups.id, existing.id)).limit(1);
        await deps.audit?.({ entity: "delivery_strategy_groups", entityPublicId: row!.id, operation: "update", changes: values });
        return toGroupDto(row!);
      }

      const id = newGroupId();
      await commit(
        db,
        [
          ...(orgId ? [guard("EXISTS (SELECT 1 FROM organization WHERE id = ?)", [orgId])] : []),
          db.insert(s.deliveryStrategyGroups).values({
            id,
            ...values,
            organizationId: orgId,
            createdAt: at,
            updatedAt: at,
            createdBy: actorId,
            updatedBy: actorId,
          } as never),
        ],
        () => new NotFoundError("Organization not found"),
      );
      const [row] = await db.select().from(s.deliveryStrategyGroups).where(eq(s.deliveryStrategyGroups.id, id)).limit(1);
      await deps.audit?.({ entity: "delivery_strategy_groups", entityPublicId: row!.id, operation: "create", changes: values });
      return toGroupDto(row!);
    },

    async saveAddressTag(input: DeliveryChargeRuleInput, orgId: string | null = null): Promise<DeliveryChargeRuleDto> {
      const values = validateRuleInput(input, "Address tag");
      const current = input.id
        ? (
            await db
              .select({ id: s.addressTags.id })
              .from(s.addressTags)
              .where(and(eq(s.addressTags.id, input.id), orgWhere(s.addressTags.organizationId, orgId)))
              .limit(1)
          )[0]
        : null;
      if (input.id && !current) throw new NotFoundError("Address tag not found");

      const [duplicate] = await db
        .select({ id: s.addressTags.id })
        .from(s.addressTags)
        .where(and(eq(s.addressTags.name, values.name), input.id ? ne(s.addressTags.id, input.id) : undefined))
        .limit(1);
      if (duplicate) throw new ValidationError("A address tag with that name already exists");

      const at = now();
      const actorId = deps.actorId ?? null;
      const id = current ? current.id : newAddressTagId();

      if (current) {
        await commit(
          db,
          [
            ownedGuard("address_tags", id, orgId),
            db.update(s.addressTags).set({ ...values, updatedAt: at, updatedBy: actorId } as never)
              .where(and(eq(s.addressTags.id, id), orgWhere(s.addressTags.organizationId, orgId))),
          ],
          () => new NotFoundError("Address tag not found"),
        );
      } else {
        await commit(
          db,
          [
            ...(orgId ? [guard("EXISTS (SELECT 1 FROM organization WHERE id = ?)", [orgId])] : []),
            db.insert(s.addressTags).values({
              id,
              ...values,
              organizationId: orgId,
              createdAt: at,
              updatedAt: at,
              createdBy: actorId,
              updatedBy: actorId,
            } as never),
          ],
          () => new NotFoundError("Organization not found"),
        );
      }

      const [row] = await db.select().from(s.addressTags).where(eq(s.addressTags.id, id)).limit(1);
      await deps.audit?.({ entity: "address_tags", entityPublicId: row!.id, operation: current ? "update" : "create", changes: values });
      return toRuleDto(row!, false);
    },
  };
}
