import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import { createMenuService } from "../menu/service";
import { startWindow, toIso } from "../plan-builder";
import { createSettingsService } from "../settings/service";

/** One dish in the bag, from the kitchen's day list. */
export type StopItem = { label: string; code: string; dish: string; grams: number };
export type Stop = {
  deliveryId: string;
  orderId: string;
  customerName: string | null;
  phone: string | null;
  planName: string;
  meals: string;
  address: string | null;
  area: string | null;
  emirate: string | null;
  instructions: string | null;
  notes: string | null;
  dietary: string | null;
  sizeName: string;
  deliverySlot: string | null;
  makeup: boolean;
  /** Empty until the week's menu is released. */
  items: StopItem[];
};
export type Route = { key: string; area: string; emirate: string; stops: Stop[] };
export type RoutesDay = { date: string; today: string; routes: Route[]; stops: number; paused: number; noAddress: number; /** False when names, phones and addresses were left out. */ customers: boolean };

const NO_AREA = "No area";

// One day's stops for drivers, grouped by area: Ghar Ka has no routing service, so an area is a route.
export function createDispatchService(db: CrmDb, org: string, now: () => number = Date.now) {
  return {
    async day(date?: string): Promise<RoutesDay> {
      const rules = await createSettingsService(db, org, now).rules();
      const today = toIso(startWindow(new Date(now()), rules).today);
      const day = date ?? today;
      const [stops, [{ paused }], menu] = await Promise.all([
        db.all<Omit<Stop, "makeup" | "items"> & { makeup: number }>(sql`SELECT dl.id AS deliveryId, o.id AS orderId, c.name AS customerName, c.phone,
            coalesce(p.name, o.plan_key) AS planName, o.meals, coalesce(dl.address_text, o.address_text) AS address, a.area, a.emirate, a.instructions, o.notes,
            c.dietary, coalesce(z.name, '') AS sizeName, o.delivery_slot AS deliverySlot,
            dl.makeup_for IS NOT NULL AS makeup
          FROM deliveries dl JOIN orders o ON o.id = dl.order_id AND o.organization_id = dl.organization_id
          JOIN customers c ON c.id = o.customer_id AND c.organization_id = o.organization_id
          LEFT JOIN plans p ON p.organization_id = o.organization_id AND p.key = o.plan_key
          LEFT JOIN portion_sizes z ON z.organization_id = o.organization_id AND z.key = o.tier
          LEFT JOIN customer_addresses a ON a.id = CASE WHEN dl.address_text IS NOT NULL THEN dl.address_id ELSE o.address_id END AND a.organization_id = o.organization_id
          WHERE dl.organization_id = ${org} AND dl.date = ${day} AND dl.status = 'scheduled'
          ORDER BY a.emirate, a.area COLLATE NOCASE, c.name COLLATE NOCASE`),
        db.all<{ paused: number }>(sql`SELECT count(*) AS paused FROM deliveries WHERE organization_id = ${org} AND date = ${day} AND status = 'paused'`),
        createMenuService(db, org, now).dayList(day),
      ]);
      const items = new Map<string, StopItem[]>();
      for (const r of menu.rows) items.set(r.orderId, [...(items.get(r.orderId) ?? []), { label: r.categoryLabel, code: r.code, dish: r.dishName, grams: r.grams }]);
      const routes = new Map<string, Route>();
      for (const { makeup, ...s } of stops) {
        const area = s.area?.trim() || NO_AREA;
        const emirate = s.emirate ?? "";
        const key = `${emirate}|${area.toLowerCase()}`;
        const route = routes.get(key) ?? { key, area, emirate, stops: [] };
        route.stops.push({ ...s, makeup: Boolean(makeup), items: items.get(s.orderId) ?? [] });
        routes.set(key, route);
      }
      return {
        date: day,
        today,
        routes: [...routes.values()],
        stops: stops.length,
        paused,
        noAddress: stops.filter((s) => !s.address).length,
        customers: true,
      };
    },
  };
}

// Names, phones, addresses, notes and exclusions stay on the server for a viewer without customer:read.
export function withoutCustomers(day: RoutesDay): RoutesDay {
  return {
    ...day,
    customers: false,
    routes: day.routes.map((r) => ({ ...r, stops: r.stops.map((s) => ({ ...s, customerName: null, phone: null, address: null, instructions: null, notes: null, dietary: null })) })),
  };
}
