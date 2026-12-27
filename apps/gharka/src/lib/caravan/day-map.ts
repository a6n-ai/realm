import type { CaravanClient, DeliveryInput, DeliveryView, Point } from "@caravan/sdk";
import type { RoutesDay, Stop } from "../dispatch/service";

/** `unsent`: Caravan does not have this stop, or has it at another address. */
export type PinState = "found" | "doubtful" | "pending" | "not_found" | "unsent" | "no_address";
export type MapStop = Pick<Stop, "deliveryId" | "orderId" | "customerName" | "phone" | "planName" | "address" | "area" | "emirate" | "deliverySlot"> & { pin: PinState; point: Point | null };
export type CaravanProblem = "caravan_off" | "caravan_key" | "caravan_down";
export type DayMap = { date: string; today: string; stops: MapStop[]; problem: CaravanProblem | null };

type Client = Pick<CaravanClient, "listDeliveries" | "putDeliveries" | "removeDeliveries">;

// Only our own deliveries are ever removed; ones typed or imported in Caravan stay.
const OWN_PREFIX = "dlv_";
const MAX_LINE = 200;

const problemOf = (failed: { status: number }): CaravanProblem => (failed.status === 401 ? "caravan_key" : "caravan_down");

/** The place alone: an order's address text ends with " · " and the driver's instructions, which are no help to a lookup. */
export function addressLine(address: string | null): string | null {
  const line = address?.split(" · ")[0].trim().slice(0, MAX_LINE).trim();
  return line || null;
}

/** Names, phones and instructions stay here: Caravan only needs the place to find it. */
export function toDelivery(stop: Stop, date: string, revision: number): DeliveryInput | null {
  const line = addressLine(stop.address);
  if (!line) return null;
  const [from, to] = stop.deliverySlot?.split("-") ?? [];
  return { externalId: stop.deliveryId, orderRef: stop.orderId, date, revision, address: { line, country: "AE" }, window: from && to && to > from ? { from, to } : null };
}

function pinOf(stop: Stop, held: DeliveryView | undefined): Pick<MapStop, "pin" | "point"> {
  const line = addressLine(stop.address);
  if (!line) return { pin: "no_address", point: null };
  // A point found for an address that has since changed is the wrong place.
  if (!held || held.address.line !== line) return { pin: "unsent", point: null };
  const { status, point, source } = held.location;
  if (!point) return { pin: status === "pending" ? "pending" : "not_found", point: null };
  return { pin: status === "doubtful" && source !== "staff" ? "doubtful" : "found", point };
}

/** Reads only: opening the map never starts an address lookup. */
export async function dayMap(day: RoutesDay, client: Client | null): Promise<DayMap> {
  const held = client ? await client.listDeliveries(day.date) : null;
  const byId = new Map(held?.ok ? held.data.map((d) => [d.externalId, d]) : []);
  return {
    date: day.date,
    today: day.today,
    problem: !held ? "caravan_off" : held.ok ? null : problemOf(held),
    stops: day.routes.flatMap((r) =>
      r.stops.map((s) => ({
        deliveryId: s.deliveryId,
        orderId: s.orderId,
        customerName: s.customerName,
        phone: s.phone,
        planName: s.planName,
        address: s.address,
        area: s.area,
        emirate: s.emirate,
        deliverySlot: s.deliverySlot,
        ...pinOf(s, byId.get(s.deliveryId)),
      })),
    ),
  };
}

export type SendResult = { ok: true; sent: number; removed: number; refused: number } | { ok: false; code: CaravanProblem };

/** Sends the day's addresses and removes our stops that no longer go out. Safe to repeat. */
export async function sendDay(day: RoutesDay, client: Client | null, now: number = Date.now()): Promise<SendResult> {
  if (!client) return { ok: false, code: "caravan_off" };
  const held = await client.listDeliveries(day.date);
  if (!held.ok) return { ok: false, code: problemOf(held) };
  const revision = Math.floor(now / 1000);
  const deliveries = day.routes.flatMap((r) => r.stops).flatMap((s) => toDelivery(s, day.date, revision) ?? []);

  let sent = 0;
  if (deliveries.length) {
    const put = await client.putDeliveries(deliveries);
    if (!put.ok) return { ok: false, code: problemOf(put) };
    sent = put.data.filter((r) => r.result === "saved" || r.result === "unchanged").length;
  }

  const going = new Set(deliveries.map((d) => d.externalId));
  const stale = held.data.map((d) => d.externalId).filter((id) => id.startsWith(OWN_PREFIX) && !going.has(id));
  let removed = 0;
  if (stale.length) {
    const gone = await client.removeDeliveries(stale.map((externalId) => ({ externalId, revision })));
    if (!gone.ok) return { ok: false, code: problemOf(gone) };
    removed = gone.data.filter((r) => r.result === "removed").length;
  }
  return { ok: true, sent, removed, refused: deliveries.length - sent };
}
