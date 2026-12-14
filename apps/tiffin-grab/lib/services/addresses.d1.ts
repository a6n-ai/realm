import { ValidationError } from "@foundry/commons";
import { makePublicId } from "@foundry/database";
import { addressKey, defaultLabel, locationChanged, normalizeAddressInput, toSnapshot, type AddressInput, type AddressSnapshot, type SavedAddress } from "@foundry/address";
import { and, asc, desc, eq, inArray, isNull, ne, notInArray, or } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { Calendar } from "@/lib/deliveries/calendar/calendar";
import { isCutoffPassed } from "@/lib/dates/cutoff";
import { formatAddressLine } from "@/lib/catalog/address-line";
import { ENDED } from "@/lib/orders/status";
import { withLease, withOrderLock } from "@/lib/orders/order-lock.d1";

export type AddressScope = { userId: string; orgId?: string | null };
type Row = typeof s.customerAddresses.$inferSelect;

export type AddressDeps = {
  /** Stored coordinates; a failure never blocks a save. */
  geocode?(address: string): Promise<{ lat: number; lng: number } | null>;
  /** The delivery zone a snapshot falls in, or null when none serves it. */
  zoneFor(snapshot: AddressSnapshot, orgId: string | null): Promise<string | null>;
  audit?(e: { entity: string; entityPublicId: string; operation: "create" | "update" | "delete"; changes: Record<string, unknown> }): Promise<void>;
  actor?(): Promise<string | null>;
  now?(): number;
};

/** A plan or delivery could not follow the address: the address itself is saved, and `retargetAddress` finishes the rest. */
export class AddressRetargetError extends Error {
  constructor(readonly orderIds: string[]) {
    super(`Address saved, but ${orderIds.length} plan${orderIds.length === 1 ? "" : "s"} could not be updated yet. Try again in a moment.`);
  }
}

const newActivityId = makePublicId("oac");

const snapshotColumns = (a: AddressSnapshot) => ({
  fullName: a.fullName,
  addressLine: a.addressLine,
  addressUnit: a.addressUnit,
  city: a.city,
  postalCode: a.postalCode,
  deliveryInstructions: a.deliveryInstructions,
});

function toSaved(r: Row): SavedAddress {
  return {
    publicId: r.id, label: r.label, fullName: r.fullName, addressLine: r.addressLine, addressUnit: r.addressUnit, city: r.city, province: r.province,
    postalCode: r.postalCode, deliveryInstructions: r.deliveryInstructions, isDefault: r.isDefault, lat: r.lat == null ? null : Number(r.lat), lng: r.lng == null ? null : Number(r.lng),
  };
}

/**
 * Points every open delivery and live plan using `fromAddressId` at `to` (snapshot and zone). `plansOnly`: leave one-day re-addresses alone
 * (a new default moves plans, not a day the customer sent somewhere on purpose). Finished plans keep their snapshot. Each order is its own
 * guarded commit under its own lock, and the zone check runs before the first write: nothing moves when a delivery would be unserved.
 * Safe to repeat. Returns the orders that could not be updated (lock busy, calendar changed): call again for those.
 */
export async function retargetAddress(db: Db, deps: AddressDeps, a: { fromAddressId: string; toAddressId: string; to: AddressSnapshot; plansOnly?: boolean }): Promise<string[]> {
  const now = deps.now?.() ?? Date.now();
  const open = (d: { status: string; cutoffAt: number }) => d.status === "scheduled" && !isCutoffPassed(d.cutoffAt, now);
  const direct = a.plansOnly ? [] : (await db.select({ id: s.deliveries.id, orderId: s.deliveries.orderId, status: s.deliveries.status, cutoffAt: s.deliveries.cutoffAt, deliveryDate: s.deliveries.deliveryDate })
    .from(s.deliveries).where(eq(s.deliveries.addressId, a.fromAddressId))).filter(open);
  const plans = await db.select({ id: s.orders.id, orgId: s.orders.organizationId }).from(s.orders).where(and(eq(s.orders.addressId, a.fromAddressId), notInArray(s.orders.status, [...ENDED])));
  const inheriting = plans.length
    ? (await db.select({ orderId: s.deliveries.orderId, status: s.deliveries.status, cutoffAt: s.deliveries.cutoffAt }).from(s.deliveries)
        .where(and(inArray(s.deliveries.orderId, plans.map((p) => p.id)), isNull(s.deliveries.addressLine)))).filter(open)
    : [];
  if (!direct.length && !plans.length) return [];
  const zoneId = await deps.zoneFor(a.to, plans[0]?.orgId ?? null);
  const affected = direct.length + inheriting.length;
  if (zoneId == null && affected > 0) {
    throw new ValidationError(`We don't deliver to ${a.to.postalCode} — ${affected} upcoming ${affected === 1 ? "delivery uses" : "deliveries use"} this address`);
  }
  const planIds = new Set(plans.map((p) => p.id));
  const orderIds = [...new Set([...plans.map((p) => p.id), ...direct.map((d) => d.orderId)])].sort();
  const failed: string[] = [];
  const line = formatAddressLine(a.to);
  for (const orderId of orderIds) {
    try {
      await withOrderLock(orderId, async () => {
        const cal = await Calendar.load(db, orderId, now);
        if (!cal) return;
        const mine = [...cal.deliveries.values()];
        const moved = a.plansOnly ? [] : mine.filter((d) => d.addressId === a.fromAddressId && open(d));
        if (planIds.has(orderId)) {
          const o = cal.order;
          const old = formatAddressLine(o);
          if (old !== line) {
            const firstMoved = [...moved, ...mine.filter((d) => d.addressLine == null && open(d))].map((d) => d.deliveryDate).sort()[0];
            cal.also(db.insert(s.orderActivities).values({
              id: newActivityId(), orderId, type: "delivery_address_changed", createdBy: await deps.actor?.() ?? null, organizationId: o.organizationId,
              note: `Plan address changed to ${line} (was ${old}). ${firstMoved ? `Applies from ${firstMoved}; deliveries past their cutoff keep the old address.` : "No open deliveries left to move."}`,
            } as never));
          }
          // A delivery with no address of its own reads the order's: the ones that cannot change now keep what they showed.
          for (const d of mine) {
            if (d.addressLine == null && !open(d)) {
              cal.update(d.id, { fullName: o.fullName, addressLine: o.addressLine, addressUnit: o.addressUnit, city: o.city, postalCode: o.postalCode, deliveryInstructions: o.deliveryInstructions, zoneId: o.zoneId });
            }
          }
          cal.also(db.update(s.orders).set({ ...snapshotColumns(a.to), fullName: a.to.fullName ?? undefined, addressId: a.toAddressId, ...(zoneId != null ? { zoneId } : {}) }).where(eq(s.orders.id, orderId)));
        }
        for (const d of moved) cal.update(d.id, { ...snapshotColumns(a.to), fullName: a.to.fullName ?? undefined, addressId: a.toAddressId, zoneId });
        await cal.commit(async () => true);
      });
    } catch {
      failed.push(orderId);
    }
  }
  return failed;
}

export function createAddressServiceD1(db: Db, deps: AddressDeps) {
  const t = s.customerAddresses;
  const nowMs = () => deps.now?.() ?? Date.now();
  const owned = (scope: AddressScope) =>
    and(eq(t.userId, scope.userId), isNull(t.archivedAt), scope.orgId ? or(eq(t.organizationId, scope.orgId), isNull(t.organizationId)) : undefined);
  const bookKey = (scope: AddressScope) => `address-book:${scope.userId}`;
  const geocode = async (a: AddressSnapshot) => (deps.geocode ? await deps.geocode([a.addressLine, a.city, a.postalCode].join(", ")).catch(() => null) : null);
  const coords = (p: { lat: number; lng: number } | null) => (p ? { lat: p.lat.toFixed(6), lng: p.lng.toFixed(6) } : { lat: null, lng: null });
  const audit = async (e: Parameters<NonNullable<AddressDeps["audit"]>>[0]) => void (await deps.audit?.(e));
  const rowsOf = (scope: AddressScope, exceptId?: string) => db.select().from(t).where(and(owned(scope), exceptId ? ne(t.id, exceptId) : undefined));

  async function getRow(scope: AddressScope, id: string): Promise<Row> {
    const [row] = await db.select().from(t).where(and(owned(scope), eq(t.id, id))).limit(1);
    if (!row) throw new ValidationError("Address not found");
    return row;
  }
  const findSame = (rows: Row[], v: { addressLine: string; addressUnit: string | null; postalCode: string }) => rows.find((r) => addressKey(r) === addressKey(v)) ?? null;

  /** The default is the account address: the profile columns mirror it so every screen agrees. */
  const mirrorProfile = (userId: string, a: AddressSnapshot) =>
    db.update(s.users).set({ addressLine: a.addressLine, addressUnit: a.addressUnit, city: a.city, postalCode: a.postalCode, updatedAt: nowMs() }).where(eq(s.users.id, userId));

  async function retarget(scope: AddressScope, a: Parameters<typeof retargetAddress>[2]) {
    const failed = await retargetAddress(db, deps, a);
    if (failed.length) throw new AddressRetargetError(failed);
  }

  async function create(
    scope: AddressScope,
    input: AddressInput,
    opts: { makeDefault?: boolean; coords?: { lat: number; lng: number } | null; ifExists?: "reuse" } = {},
  ): Promise<SavedAddress & { id: string }> {
    const v = normalizeAddressInput(input);
    if (opts.ifExists === "reuse") {
      const same = findSame(await rowsOf(scope), v);
      if (same) return { ...toSaved(same), id: same.id };
    }
    const point = opts.coords !== undefined ? opts.coords : await geocode(v);
    const by = (await deps.actor?.()) ?? null;
    // One book at a time per customer: two first addresses would otherwise both claim the default.
    const out = await withLease(bookKey(scope), async () => {
      const all = await rowsOf(scope);
      const same = findSame(all, v);
      if (same) {
        if (opts.ifExists === "reuse") return { row: same, created: false, prev: null as Row | null };
        throw new ValidationError(`This address is already saved as "${same.label}"`);
      }
      const labels = all.map((r) => r.label);
      const isFirst = labels.length === 0;
      const label = v.label ?? defaultLabel(v, labels, isFirst);
      if (v.label && labels.some((l) => l.toLowerCase() === label.toLowerCase())) throw new ValidationError(`You already have an address called "${label}"`);
      const makeDefault = isFirst || opts.makeDefault === true;
      const prev = makeDefault ? all.find((r) => r.isDefault) ?? null : null;
      const id = makePublicId("adr")();
      const ops = [
        ...(makeDefault ? [db.update(t).set({ isDefault: false, updatedAt: nowMs(), updatedBy: by }).where(and(owned(scope), eq(t.isDefault, true)))] : []),
        db.insert(t).values({ ...v, id, label, ...coords(point), userId: scope.userId, organizationId: scope.orgId ?? null, isDefault: makeDefault, createdBy: by, updatedBy: by } as never),
        ...(makeDefault ? [mirrorProfile(scope.userId, toSnapshot(v as AddressSnapshot))] : []),
      ];
      await db.batch(ops as never);
      return { row: await getRow(scope, id), created: true, prev };
    });
    if (out.created) {
      if (out.prev && out.row.isDefault) await retargetAddress(db, deps, { fromAddressId: out.prev.id, toAddressId: out.row.id, to: toSnapshot(out.row), plansOnly: true }).then((f) => { if (f.length) throw new AddressRetargetError(f); });
      await audit({ entity: "customer_addresses", entityPublicId: out.row.id, operation: "create", changes: { ...v, label: out.row.label } });
    }
    return { ...toSaved(out.row), id: out.row.id };
  }

  /** Reads what an edit would move and refuses with the zone message, writing nothing. */
  async function assertServed(addressId: string, to: AddressSnapshot, scope: AddressScope): Promise<void> {
    const now = nowMs();
    const open = (d: { status: string; cutoffAt: number }) => d.status === "scheduled" && !isCutoffPassed(d.cutoffAt, now);
    const direct = (await db.select({ status: s.deliveries.status, cutoffAt: s.deliveries.cutoffAt }).from(s.deliveries).where(eq(s.deliveries.addressId, addressId))).filter(open);
    const plans = await db.select({ id: s.orders.id, orgId: s.orders.organizationId }).from(s.orders).where(and(eq(s.orders.addressId, addressId), notInArray(s.orders.status, [...ENDED])));
    const inheriting = plans.length
      ? (await db.select({ status: s.deliveries.status, cutoffAt: s.deliveries.cutoffAt }).from(s.deliveries).where(and(inArray(s.deliveries.orderId, plans.map((p) => p.id)), isNull(s.deliveries.addressLine)))).filter(open)
      : [];
    const n = direct.length + inheriting.length;
    if (n > 0 && (await deps.zoneFor(to, plans[0]?.orgId ?? scope.orgId ?? null)) == null) {
      throw new ValidationError(`We don't deliver to ${to.postalCode} — ${n} upcoming ${n === 1 ? "delivery uses" : "deliveries use"} this address`);
    }
  }

  /** Anything still editable points at it: blocks archiving the only address. */
  async function inUse(addressId: string): Promise<boolean> {
    const now = nowMs();
    const open = (d: { status: string; cutoffAt: number }) => d.status === "scheduled" && !isCutoffPassed(d.cutoffAt, now);
    const direct = (await db.select({ status: s.deliveries.status, cutoffAt: s.deliveries.cutoffAt }).from(s.deliveries).where(eq(s.deliveries.addressId, addressId))).filter(open);
    if (direct.length) return true;
    const plans = await db.select({ id: s.orders.id }).from(s.orders).where(eq(s.orders.addressId, addressId));
    if (!plans.length) return false;
    return (await db.select({ status: s.deliveries.status, cutoffAt: s.deliveries.cutoffAt }).from(s.deliveries).where(inArray(s.deliveries.orderId, plans.map((p) => p.id)))).some(open);
  }

  return {
    getRow,
    create,
    assertServed,
    inUse,
    async list(scope: AddressScope): Promise<SavedAddress[]> {
      return (await db.select().from(t).where(owned(scope)).orderBy(desc(t.isDefault), asc(t.label))).map(toSaved);
    },

    async update(scope: AddressScope, id: string, input: AddressInput): Promise<SavedAddress> {
      const v = normalizeAddressInput(input);
      const by = (await deps.actor?.()) ?? null;
      const first = await getRow(scope, id);
      const target = toSnapshot(v as AddressSnapshot);
      // Geocoded before the lease, so no network call holds the book.
      const point = locationChanged(toSnapshot(first), target) ? await geocode(target) : first.lat == null || first.lng == null ? null : { lat: Number(first.lat), lng: Number(first.lng) };
      const { updated, before } = await withLease(bookKey(scope), async () => {
        const before = await getRow(scope, id);
        // Forms without a province omit it; only an explicit null clears it. A new first postal letter can mean another province.
        if (input.province === undefined && v.postalCode[0] === before.postalCode[0]) v.province = before.province;
        const same = findSame(await rowsOf(scope, before.id), v);
        if (same) throw new ValidationError(`This address is already saved as "${same.label}"`);
        const label = v.label ?? before.label;
        if (label.toLowerCase() !== before.label.toLowerCase() && (await rowsOf(scope, before.id)).some((r) => r.label.toLowerCase() === label.toLowerCase())) {
          throw new ValidationError(`You already have an address called "${label}"`);
        }
        const moved = locationChanged(toSnapshot(before), target);
        // Refuse before writing when a delivery would be unserved, as the Postgres edit rolled back.
        await assertServed(before.id, target, scope);
        await db.batch([
          db.update(t).set({ ...v, label, ...(moved ? coords(point) : {}), updatedAt: nowMs(), updatedBy: by }).where(eq(t.id, before.id)),
          ...(before.isDefault ? [mirrorProfile(scope.userId, target)] : []),
        ] as never);
        return { updated: await getRow(scope, id), before };
      });
      await retarget(scope, { fromAddressId: before.id, toAddressId: before.id, to: toSnapshot(updated) });
      await audit({ entity: "customer_addresses", entityPublicId: id, operation: "update", changes: { ...v } });
      return toSaved(updated);
    },

    async setDefault(scope: AddressScope, id: string): Promise<void> {
      const by = (await deps.actor?.()) ?? null;
      const prev = await withLease(bookKey(scope), async () => {
        const row = await getRow(scope, id);
        if (row.isDefault) return undefined;
        const prev = (await rowsOf(scope)).find((r) => r.isDefault) ?? null;
        await db.batch([
          db.update(t).set({ isDefault: false, updatedAt: nowMs(), updatedBy: by }).where(and(owned(scope), eq(t.isDefault, true))),
          db.update(t).set({ isDefault: true, updatedAt: nowMs(), updatedBy: by }).where(eq(t.id, row.id)),
          mirrorProfile(scope.userId, toSnapshot(row)),
        ] as never);
        return { prev, row };
      });
      if (!prev) return;
      if (prev.prev) await retarget(scope, { fromAddressId: prev.prev.id, toAddressId: prev.row.id, to: toSnapshot(prev.row), plansOnly: true });
      await audit({ entity: "customer_addresses", entityPublicId: id, operation: "update", changes: { isDefault: true } });
    },

    async archive(scope: AddressScope, id: string): Promise<{ movedToDefault: boolean }> {
      const by = (await deps.actor?.()) ?? null;
      const result = await withLease(bookKey(scope), async () => {
        const row = await getRow(scope, id);
        let target: Row | null = null;
        if (row.isDefault) {
          if ((await rowsOf(scope, row.id)).length > 0) throw new ValidationError("Make another address the default first");
          if (await inUse(row.id)) throw new ValidationError("Upcoming deliveries still use this address — add another address first");
        } else {
          target = (await rowsOf(scope)).find((r) => r.isDefault) ?? null;
          // Plans and days on it move to the default; refuse first if that default is out of zone.
          if (target) await assertServed(row.id, toSnapshot(target), scope);
        }
        await db.update(t).set({ archivedAt: nowMs(), isDefault: false, updatedAt: nowMs(), updatedBy: by }).where(eq(t.id, row.id));
        return { row, target };
      });
      if (result.target) await retarget(scope, { fromAddressId: result.row.id, toAddressId: result.target.id, to: toSnapshot(result.target) });
      await audit({ entity: "customer_addresses", entityPublicId: id, operation: "delete", changes: {} });
      return { movedToDefault: !result.row.isDefault };
    },

  };
}
