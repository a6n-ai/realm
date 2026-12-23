// What a customer (or staff acting for one) does to a single delivery: re-address, reschedule, pick meals, swap categories. Same names and
// argument order as the PG services, so an entry point only changes its import path. The db, the caller and the calendar are bound here.
// Every call first checks the caller may manage the delivery (its customer, or staff of its client); the acting user is the session, so the
// PG actor slot is kept and ignored. Stops OptimoRoute holds for an old day are removed after the commit; re-pushing a moved stop is not
// ported (OptimoRoute is being replaced).
import type { AddressInput } from "@foundry/address";
import { NotFoundError } from "@foundry/commons";
import { eq } from "drizzle-orm";
import { db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { getSession } from "@/lib/auth/session.d1";
import { loadCatalogSnapshotD1 } from "@/lib/catalog/load.d1";
import { geocodeAddress } from "@/lib/catalog/serviceable.d1";
import { findZoneWith } from "@/lib/catalog/zone-match.d1";
import type { DropOffValue } from "@/lib/catalog/drop-off";
import { d1CalendarDeps } from "@/lib/deliveries/calendar/deps.d1";
import { setDeliveryAddress as setAddress } from "@/lib/deliveries/calendar/address";
import { rescheduleDelivery as reschedule } from "@/lib/deliveries/calendar/reschedule";
import { recordAuditD1 } from "@/lib/identity/audit.d1";
import * as swaps from "@/lib/menu/category-swaps.d1";
import * as picks from "@/lib/menu/meal-picks.service.d1";
import * as swapOptions from "@/lib/menu/swap-options.service.d1";
import { zoneEnvD1 } from "@/lib/orders/create-order.wiring.d1";
import { refreshStopBestEffort, removeStopsBestEffort } from "@/lib/optimoroute/stops.d1";
import { createAddressServiceD1, type AddressScope } from "@/lib/services/addresses.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { caller } from "./caller.d1";
import { assertCanManageDelivery } from "./order-access.d1";

type Unused = unknown;
export type { MealPickInput } from "@/lib/menu/meal-picks.service.d1";

const me = async () => (await getSession())?.user?.id ?? null;

/** Who is picking, as the pick service takes it: the customer, or staff with the clients they see. */
async function pickActor(): Promise<picks.PickActor> {
  const c = await caller();
  if (!c.userId) throw new NotFoundError("Delivery not found");
  return c.staff ? { kind: "staff", userId: c.userId, visible: c.staff.visible, canWrite: c.staff.canWrite } : { kind: "customer", userId: c.userId };
}

async function zoneFor(snapshot: { addressLine: string; city: string; postalCode: string }, orgId: string | null) {
  const { zones } = await loadCatalogSnapshotD1(db, await getAppSettingsD1(db), orgId);
  const address = [snapshot.addressLine, snapshot.city, snapshot.postalCode].join(", ");
  return (await findZoneWith(zoneEnvD1(db, geocodeAddress), zones, { postalCode: snapshot.postalCode, address }, orgId))?.publicId ?? null;
}
/** What the address book needs outside the database: geocoding, the audit trail, the acting user and the delivery zone an address falls in. */
export const addressDeps = () => ({ geocode: geocodeAddress, audit: async (e: Parameters<typeof recordAuditD1>[1] extends infer T ? Omit<T & object, "createdBy"> : never) => recordAuditD1(db, { ...(e as object), createdBy: await me() } as never), actor: me, zoneFor });
const book = () => createAddressServiceD1(db, addressDeps());

export async function setDeliveryAddress(
  deliveryId: string,
  pick: { addressPublicId?: string; addressId?: string; newAddress?: AddressInput; dropOff?: DropOffValue },
  scope: AddressScope,
  _actorId?: Unused,
): Promise<void> {
  await assertCanManageDelivery(deliveryId);
  // The address book is the order owner's, whoever is calling: a scope naming anyone else is refused.
  const [owner] = await db.select({ userId: s.orders.userId, orgId: s.orders.organizationId }).from(s.deliveries)
    .innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId)).where(eq(s.deliveries.id, deliveryId)).limit(1);
  if (!owner?.userId || owner.userId !== scope.userId) throw new NotFoundError("Delivery not found");
  const { addressPublicId, addressId, ...rest } = pick;
  const { refreshIds } = await setAddress(db, deliveryId, { ...rest, addressId: addressId ?? addressPublicId }, scope, await me(), book(), zoneFor);
  for (const id of refreshIds) await refreshStopBestEffort(db, d1CalendarDeps(db), id);
}

export async function rescheduleDelivery(
  deliveryId: string,
  eatingDateIso: string,
  _actorId?: Unused,
  sourceEatDate: string | null = null,
  count = 1,
  note?: (carriedOn: string) => string,
): Promise<{ merged: boolean; carriedOn: string }> {
  await assertCanManageDelivery(deliveryId);
  const { oldStop, merged, carriedOn, refreshIds } = await reschedule(db, deliveryId, eatingDateIso, await me(), d1CalendarDeps(db), { sourceEatDate, count, note });
  if (oldStop) await removeStopsBestEffort(db, [oldStop]);
  for (const id of refreshIds) await refreshStopBestEffort(db, d1CalendarDeps(db), id);
  return { merged, carriedOn };
}

export async function saveMeals(deliveryId: string, list: picks.MealPickInput[], _by?: Unused): Promise<void> {
  const actor = await pickActor();
  await picks.saveMeals(db, d1CalendarDeps(db), actor, deliveryId, list);
}

export async function applyDeliverySwap(
  deliveryId: string,
  fromCategory: string,
  toCategory: string,
  fromPicks: number,
  _actorId?: Unused,
  forDate?: string,
  fromRow?: number | null,
): Promise<void> {
  await assertCanManageDelivery(deliveryId);
  await swaps.applyDeliverySwap(db, deliveryId, fromCategory, toCategory, fromPicks, await me(), forDate, fromRow);
}

export async function removeDeliverySwap(deliveryId: string, appliedSwapId: string, _actorId?: Unused, forDate?: string): Promise<void> {
  await assertCanManageDelivery(deliveryId);
  await swaps.removeDeliverySwap(db, deliveryId, appliedSwapId, await me(), forDate);
}

export async function listValidSwapOptionsForDelivery(deliveryId: string, opts?: Parameters<typeof swapOptions.listValidSwapOptionsForDelivery>[3]) {
  await assertCanManageDelivery(deliveryId);
  return swapOptions.listValidSwapOptionsForDelivery(db, await pickActor(), deliveryId, opts);
}
