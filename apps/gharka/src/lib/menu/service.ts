import { itemSlot, itemSlotLabel, itemTimeIds } from "../catalog/item-time";
import { atomic, newId } from "@foundry/database";
import { type SQL, sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Actor } from "../auth/actor";
import { cycleDay } from "../kitchen/cycle";
import { menuCycle } from "../kitchen/settings";
import { round } from "../kitchen/nutrition";
import { vegCheck } from "../catalog/veg";
import { cutoffAt } from "../orders/schedule";
import { addDays, fromIso, isDeliveryDay, mondayOf, startWindow, toIso } from "../plan-builder";
import type { BusinessRules } from "../rules";
import { createSettingsService } from "../settings/service";
import { allowedDishes, type MealItem, type MenuDish, mealFor, pickDish } from "./meal-for";
import type { AddItemInput } from "./schemas";

// TiffinGrab's day keys, Monday first.
const WEEK_DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type WeekDay = (typeof WEEK_DAYS)[number];
const dayKey = (date: string) => WEEK_DAYS[(fromIso(date).getUTCDay() + 6) % 7];
const datesOf = (weekStart: string) => WEEK_DAYS.map((_, i) => toIso(addDays(fromIso(weekStart), i)));

export type MenuItemRow = { id: string; category: string; dishId: string; code: string; name: string; veg: boolean; active: boolean; isDefault: boolean; position: number; planKeys: string[] };
/**
 * `fix` is what gives the meal a dish: `repeat` = the plan has dishes for it, only not on this day; `recipe` = its dishes have no
 * recipe for the plan; `cycle` = its dishes have no cycle day; `dish` = no dish is offered to the plan. Any of them stops a release.
 */
export type Missing = { date: string; category: string; categoryLabel: string; planKey: string; planName: string; fix: "repeat" | "recipe" | "cycle" | "dish" };
export type Week = {
  weekStart: string;
  today: string;
  /** Null while the week is not filled. */
  status: "draft" | "released" | null;
  releasedAt: number | null;
  categories: { key: string; label: string }[];
  plans: PlanOption[];
  days: { date: string; day: WeekDay; delivery: boolean; items: MenuItemRow[] }[];
  missing: Missing[];
};
/** What the calendar shows of a dish on a day, and nothing more. */
export type PlanOption = { key: string; name: string };
export type CalendarItem = { category: string; code: string; name: string; veg: boolean; isDefault: boolean; planKeys: string[] };
export type CalendarDay = { date: string; day: WeekDay; delivery: boolean; cycleDay: number; items: CalendarItem[] };
/** A week with no status is a preview from the cycle: what fill would create, written nowhere. */
export type CalendarWeek = { weekStart: string; status: "draft" | "released" | null; days: CalendarDay[]; missing: Missing[] };
/** A week's status and nothing else: what the week strip needs. */
export type WeekStatus = { weekStart: string; status: "draft" | "released" | null };
export type Calendar = {
  today: string;
  cycleStart: string;
  cycleDays: number;
  todayCycleDay: number;
  categories: { key: string; label: string }[];
  plans: PlanOption[];
  weeks: CalendarWeek[];
};
export type CategoryDish = { id: string; code: string; name: string; veg: boolean; option: string; cycleDay: number; planKeys: string[] };
/** Who and where, for the label: all null for someone without `kitchen:labels`. */
type Customer = {
  orderId: string;
  customerId: string | null;
  customerName: string | null;
  phone: string | null;
  address: string | null;
  area: string | null;
  emirate: string | null;
  notes: string | null;
  dietary: string | null;
  planKey: string;
  planName: string;
  tier: string;
  sizeName: string;
  meals: string;
  deliverySlot: string | null;
};
export type DayRow = Customer & { category: string; categoryLabel: string; dishId: string; code: string; dishName: string; grams: number };
export type DayWarning = Customer & { reason: "no_meal_size" | "not_released" | "no_item" | "no_dish"; category: string | null; categoryLabel: string | null };
export type DishTotal = { dishId: string; code: string; name: string; category: string; portions: number; grams: number };
export type DayList = { date: string; released: boolean; rows: DayRow[]; warnings: DayWarning[]; totals: DishTotal[] };

type Refused<C extends string> = { ok: false; code: C };
export type FillResult = { ok: true } | Refused<"exists" | "no_delivery_days">;
export type ReleaseResult = { ok: true } | Refused<"not_found" | "released"> | { ok: false; code: "incomplete"; missing: Missing[] };
export type FillGapsResult = { ok: true; added: number; missing: Missing[] } | Refused<"not_found">;
export type ItemResult = { ok: true } | Refused<"not_found" | "invalid" | "duplicate">;

type WeekRow = { id: string; status: "draft" | "released"; released_at: number | null };
type DayItem = MenuItemRow & MenuDish & { day: WeekDay };
type SizeItem = MealItem & { mealSizeId: string; label: string; time: string };
export type DishOption = { dishId: string; name: string; veg: boolean; image: string | null };
/** One meal of a day: what the order gets and what it could have instead. */
export type OrderDayDish = { key: string; category: string; dishId: string; name: string; veg: boolean; image: string | null; chosen: boolean; options: DishOption[] };

export type CustomerWeek = { today: string; days: { date: string; meals: { key: string; label: string; dishes: DishOption[] }[] }[] };

export function withoutNames(list: DayList): DayList {
  const hide = <T extends Customer>(r: T): T => ({ ...r, customerId: null, customerName: null, phone: null, address: null, area: null, emirate: null, notes: null, dietary: null });
  return { ...list, rows: list.rows.map(hide), warnings: list.warnings.map(hide) };
}

const changed = (r: unknown) => (r as { meta?: { changes?: number } })?.meta?.changes === 1;
const notFound = { ok: false, code: "not_found" } as const;

// Weekly menus and the kitchen's day list, bound to one organisation. Every write is audited in its own batch.
export function createMenuService(db: CrmDb, org: string, now: () => number = Date.now) {
  const rulesNow = () => createSettingsService(db, org, now).rules();
  const todayIn = (rules: BusinessRules) => toIso(startWindow(new Date(now()), rules).today);

  const audit = (actor: Actor, action: string, target: string, data: object) =>
    sql`INSERT INTO audit_log (id, created_at, created_by, organization_id, action, actor_id, target, data)
      SELECT ${newId("aud")}, ${now()}, ${actor.userId}, ${org}, ${action}, ${actor.userId}, ${target}, ${JSON.stringify(data)}`;

  const weekRow = async (weekStart: string) =>
    (await db.all<WeekRow>(sql`SELECT id, status, released_at FROM menu_weeks WHERE organization_id = ${org} AND week_start = ${weekStart} AND food_category = 'tiffin'`))[0];

  const planLinks = async (dishIds: SQL) => {
    const rows = await db.all<{ dish_id: string; plan_id: string; key: string; cooked: number }>(sql`SELECT l.dish_id, l.plan_id, p.key,
        EXISTS (SELECT 1 FROM recipe_lines r WHERE r.organization_id = l.organization_id AND r.dish_id = l.dish_id AND r.plan_key = p.key) AS cooked
      FROM dish_plans l
      JOIN plans p ON p.id = l.plan_id AND p.organization_id = l.organization_id
      WHERE l.organization_id = ${org} AND l.dish_id IN (${dishIds}) ORDER BY p.sort_order`);
    const out = new Map<string, { id: string; key: string; cooked: boolean }[]>();
    for (const r of rows) out.set(r.dish_id, [...(out.get(r.dish_id) ?? []), { id: r.plan_id, key: r.key, cooked: Boolean(r.cooked) }]);
    return out;
  };

  const weekItems = async (weekId: string): Promise<DayItem[]> => {
    const [rows, links] = await Promise.all([
      db.all<{ id: string; day_of_week: WeekDay; category: string; dish_id: string; code: string; name: string; veg: number; active: number; is_default: number; position: number }>(
        sql`SELECT mi.id, mi.day_of_week, c.key || coalesce('@' || t.key, '') AS category, d.id AS dish_id, d.code, d.name, d.veg, d.active, mi.is_default, mi.position
          FROM menu_items mi
          JOIN dish_categories c ON c.id = mi.category_id AND c.organization_id = mi.organization_id
          LEFT JOIN meal_times t ON t.id = mi.meal_time_id AND t.organization_id = mi.organization_id
          JOIN dishes d ON d.id = mi.dish_id AND d.organization_id = mi.organization_id
          WHERE mi.organization_id = ${org} AND mi.menu_week_id = ${weekId} ORDER BY c.sort_order, t.sort_order, mi.position, mi.rowid`,
      ),
      planLinks(sql`SELECT dish_id FROM menu_items WHERE menu_week_id = ${weekId} AND organization_id = ${org}`),
    ]);
    return rows.map((r) => ({
      id: r.id,
      day: r.day_of_week,
      category: r.category,
      dishId: r.dish_id,
      code: r.code,
      name: r.name,
      veg: Boolean(r.veg),
      active: Boolean(r.active),
      isDefault: Boolean(r.is_default),
      position: r.position,
      // A plan with no recipe for the dish would get 0 g, so it may not have it.
      planIds: (links.get(r.dish_id) ?? []).filter((p) => p.cooked).map((p) => p.id),
      planKeys: (links.get(r.dish_id) ?? []).map((p) => p.key),
    }));
  };

  /** The menu's headings: each category, and once per meal time where it has several. */
  const slots = () =>
    db.all<{ key: string; label: string; category: string }>(sql`SELECT c.key || coalesce('@' || t.key, '') AS key, c.label || coalesce(' · ' || t.label, '') AS label, c.key AS category
      FROM dish_categories c
      LEFT JOIN category_meal_times l ON l.category_id = c.id AND l.organization_id = c.organization_id
        AND (SELECT count(*) FROM category_meal_times x WHERE x.category_id = c.id AND x.organization_id = c.organization_id) > 1
      LEFT JOIN meal_times t ON t.id = l.meal_time_id AND t.organization_id = c.organization_id
      WHERE c.organization_id = ${org} ORDER BY c.sort_order, t.sort_order, t.rowid`);

  const plansList = () => db.all<PlanOption>(sql`SELECT key, name FROM plans WHERE organization_id = ${org} AND active = 1 ORDER BY sort_order`);

  /** What customers chose for one day of a week, by order and then category. */
  const choicesOf = async (weekId: string, day: WeekDay) => {
    const rows = await db.all<{ order_id: string; category: string; dish_id: string }>(sql`SELECT s.order_id, c.key || coalesce('@' || t.key, '') AS category, s.dish_id
      FROM meal_selections s JOIN dish_categories c ON c.id = s.category_id AND c.organization_id = s.organization_id
      LEFT JOIN meal_times t ON t.id = s.meal_time_id AND t.organization_id = s.organization_id
      WHERE s.organization_id = ${org} AND s.menu_week_id = ${weekId} AND s.day_of_week = ${day}`);
    const out = new Map<string, Map<string, string>>();
    for (const r of rows) out.set(r.order_id, (out.get(r.order_id) ?? new Map<string, string>()).set(r.category, r.dish_id));
    return out;
  };

  /** Every switched-on dish offered to a plan, with whether it has a recipe for that plan. */
  const offeredDishes = async () => {
    const rows = await db.all<{ id: string; category: string; cycle_day: number; option: string; code: string; veg: number; plan_id: string; cooked: number }>(
      sql`SELECT d.id, d.category, d.cycle_day, d.option, d.code, d.veg, l.plan_id,
          EXISTS (SELECT 1 FROM recipe_lines r WHERE r.organization_id = l.organization_id AND r.dish_id = d.id AND r.plan_key = p.key) AS cooked
        FROM dish_plans l
        JOIN dishes d ON d.id = l.dish_id AND d.organization_id = l.organization_id AND d.active = 1
        JOIN plans p ON p.id = l.plan_id AND p.organization_id = l.organization_id
        WHERE l.organization_id = ${org}`,
    );
    return rows.map((r) => ({ ...r, veg: Boolean(r.veg), cooked: Boolean(r.cooked) }));
  };

  /** Each date with delivery (by the settings or already scheduled), meal and plan on sale or still owed that week, with no dish to serve. */
  async function missingMeals(weekStart: string, items: DayItem[], rules: BusinessRules): Promise<Missing[]> {
    const dates = datesOf(weekStart);
    const [sold, due, offered] = await Promise.all([
      db.all<{ plan_id: string; plan_key: string; plan_name: string; veg_only: number; category: string; label: string }>(
        sql`SELECT DISTINCT p.id AS plan_id, p.key AS plan_key, p.name AS plan_name, p.veg_only, ${itemSlot} AS category, ${itemSlotLabel} AS label FROM meal_sizes m
          JOIN plans p ON p.id = m.plan_id AND p.organization_id = m.organization_id
          JOIN meal_size_items i ON i.meal_size_id = m.id AND i.organization_id = m.organization_id
          JOIN dish_categories c ON c.organization_id = i.organization_id AND c.key = i.category
          LEFT JOIN meal_times t ON t.organization_id = i.organization_id AND t.id IN ${itemTimeIds}
          WHERE m.organization_id = ${org} AND ((m.active = 1 AND p.active = 1) OR m.id IN (
            SELECT o.meal_size_id FROM deliveries dl JOIN orders o ON o.id = dl.order_id AND o.organization_id = dl.organization_id
            WHERE dl.organization_id = ${org} AND dl.status = 'scheduled' AND dl.date BETWEEN ${dates[0]} AND ${dates[6]}))
          ORDER BY c.sort_order, t.sort_order, p.sort_order`,
      ),
      // A delivery scheduled before the settings changed is still cooked.
      db.all<{ date: string }>(
        sql`SELECT DISTINCT dl.date FROM deliveries dl
          WHERE dl.organization_id = ${org} AND dl.status = 'scheduled' AND dl.date BETWEEN ${dates[0]} AND ${dates[6]}`,
      ),
      offeredDishes(),
    ]);
    const scheduled = new Set(due.map((d) => d.date));
    return dates
      // A day that has gone is cooked or not: there is nothing left to fix on it.
      .filter((date) => date >= todayIn(rules) && (isDeliveryDay(fromIso(date), rules) || scheduled.has(date)))
      .flatMap((date) => {
        const dishes = items.filter((i) => i.day === dayKey(date));
        return sold
          .filter((s) => !pickDish(dishes, { id: s.plan_id, vegOnly: Boolean(s.veg_only) }, s.category))
          .map((s) => {
            const own = offered.filter((d) => d.plan_id === s.plan_id && d.category === s.category.split("@")[0] && vegCheck(Boolean(s.veg_only), d.veg).ok);
            const fix: Missing["fix"] = own.some((d) => d.cooked && d.cycle_day > 0) ? "repeat" : own.some((d) => d.cooked) ? "cycle" : own.length ? "recipe" : "dish";
            return { date, category: s.category, categoryLabel: s.label, planKey: s.plan_key, planName: s.plan_name, fix };
          });
      });
  }

  const itemOf = async (id: string) =>
    (
      await db.all<{ week_id: string; week_start: string; day_of_week: WeekDay; category_id: string; meal_time_id: string; dish_id: string }>(
        sql`SELECT mi.menu_week_id AS week_id, w.week_start, mi.day_of_week, mi.category_id, mi.meal_time_id, mi.dish_id FROM menu_items mi
          JOIN menu_weeks w ON w.id = mi.menu_week_id AND w.organization_id = mi.organization_id
          WHERE mi.id = ${id} AND mi.organization_id = ${org}`,
      )
    )[0];

  const dishOf = async (dishId: string) =>
    (
      await db.all<{ category_id: string; category: string; active: number }>(sql`SELECT c.id AS category_id, c.key AS category, d.active FROM dishes d
        JOIN dish_categories c ON c.organization_id = d.organization_id AND c.key = d.category
        WHERE d.id = ${dishId} AND d.organization_id = ${org}`)
    )[0];

  return {
    async week(weekStart?: string): Promise<Week> {
      const rules = await rulesNow();
      const today = todayIn(rules);
      const start = weekStart ?? mondayOf(today);
      const [row, categories, plans] = await Promise.all([weekRow(start), slots().then((all) => all.map(({ key, label }) => ({ key, label }))), plansList()]);
      const items = row ? await weekItems(row.id) : [];
      return {
        weekStart: start,
        today,
        status: row?.status ?? null,
        releasedAt: row?.released_at ?? null,
        categories,
        plans,
        days: datesOf(start).map((date) => ({
          date,
          day: dayKey(date),
          delivery: isDeliveryDay(fromIso(date), rules),
          items: items.filter((i) => i.day === dayKey(date)).map(({ day: _day, planIds: _planIds, ...i }) => i),
        })),
        missing: row ? await missingMeals(start, items, rules) : [],
      };
    },

    /** The status of this week and the next ones, from the week rows alone: no items, no cycle. */
    async weekStatuses(count = 6): Promise<WeekStatus[]> {
      const first = mondayOf(todayIn(await rulesNow()));
      const starts = Array.from({ length: count }, (_, i) => toIso(addDays(fromIso(first), i * 7)));
      const rows = await db.all<{ week_start: string; status: "draft" | "released" }>(
        sql`SELECT week_start, status FROM menu_weeks WHERE organization_id = ${org} AND food_category = 'tiffin' AND week_start BETWEEN ${starts[0]!} AND ${starts[count - 1]!}`,
      );
      const status = new Map(rows.map((r) => [r.week_start, r.status]));
      return starts.map((weekStart) => ({ weekStart, status: status.get(weekStart) ?? null }));
    },

    /**
     * Consecutive weeks from `from` (this week by default) in one pass: the weeks' rows and all their items in one query each.
     * A week that was never filled is built from the cycle the way fill does it, so staff see what Fill would create.
     */
    async calendar(from?: string, count = 1): Promise<Calendar> {
      const [rules, { cycleStart, menuCycleDays }] = await Promise.all([rulesNow(), menuCycle(db, org)]);
      const today = todayIn(rules);
      const starts = Array.from({ length: count }, (_, i) => toIso(addDays(fromIso(from ?? mondayOf(today)), i * 7)));
      const [first, last] = [starts[0]!, starts[count - 1]!];
      const [weeks, categories, rows, plans, links] = await Promise.all([
        db.all<{ id: string; week_start: string; status: "draft" | "released" }>(
          sql`SELECT id, week_start, status FROM menu_weeks WHERE organization_id = ${org} AND food_category = 'tiffin' AND week_start BETWEEN ${first} AND ${last}`,
        ),
        slots(),
        db.all<{ week_start: string; day_of_week: WeekDay; category: string; dish_id: string; code: string; name: string; veg: number; is_default: number }>(
          sql`SELECT w.week_start, mi.day_of_week, c.key || coalesce('@' || t.key, '') AS category, d.id AS dish_id, d.code, d.name, d.veg, mi.is_default
            FROM menu_items mi
            LEFT JOIN meal_times t ON t.id = mi.meal_time_id AND t.organization_id = mi.organization_id
            JOIN menu_weeks w ON w.id = mi.menu_week_id AND w.organization_id = mi.organization_id
            JOIN dish_categories c ON c.id = mi.category_id AND c.organization_id = mi.organization_id
            JOIN dishes d ON d.id = mi.dish_id AND d.organization_id = mi.organization_id
            WHERE mi.organization_id = ${org} AND w.food_category = 'tiffin' AND w.week_start BETWEEN ${first} AND ${last}
            ORDER BY c.sort_order, t.sort_order, mi.position, mi.rowid`,
        ),
        plansList(),
        planLinks(sql`SELECT mi.dish_id FROM menu_items mi JOIN menu_weeks w ON w.id = mi.menu_week_id AND w.organization_id = mi.organization_id
          WHERE mi.organization_id = ${org} AND w.food_category = 'tiffin' AND w.week_start BETWEEN ${first} AND ${last}`),
      ]);
      const status = new Map(weeks.map((w) => [w.week_start, w.status]));
      const filled = new Map<string, CalendarItem[]>();
      for (const r of rows) {
        const key = `${r.week_start}/${r.day_of_week}`;
        filled.set(key, [...(filled.get(key) ?? []), { category: r.category, code: r.code, name: r.name, veg: Boolean(r.veg), isDefault: Boolean(r.is_default), planKeys: (links.get(r.dish_id) ?? []).map((l) => l.key) }]);
      }

      const open = starts.filter((s) => !status.has(s));
      const previews = new Map<number, CalendarItem[]>();
      const cycleDaysNeeded = new Set(open.flatMap(datesOf).filter((d) => isDeliveryDay(fromIso(d), rules)).map((d) => cycleDay(d, cycleStart, menuCycleDays)));
      const previewLinks = cycleDaysNeeded.size ? await planLinks(sql`SELECT id FROM dishes WHERE organization_id = ${org} AND active = 1`) : new Map<string, { key: string }[]>();
      if (cycleDaysNeeded.size) {
        const dishes = await db.all<{ id: string; cycle_day: number; category: string; option: string; code: string; name: string; veg: number }>(
          sql`SELECT d.id, d.cycle_day, d.category, d.option, d.code, d.name, d.veg FROM dishes d
            JOIN dish_categories c ON c.organization_id = d.organization_id AND c.key = d.category
            WHERE d.organization_id = ${org} AND d.active = 1 AND d.cycle_day IN (${sql.join([...cycleDaysNeeded].map((n) => sql`${n}`), sql`, `)})`,
        );
        // The order and defaults of fill(): V options first, then by option and code; lunch and dinner default to the first non-vegetarian dish, the rest to V1.
        const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
        for (const n of cycleDaysNeeded) {
          const items: CalendarItem[] = [];
          for (const c of categories) {
            const mine = dishes.filter((d) => d.cycle_day === n && d.category === c.category);
            const firstNonVeg = mine.filter((d) => !d.veg).sort((a, b) => cmp(a.option, b.option) || cmp(a.code, b.code))[0];
            const asDefault = (d: (typeof mine)[number]) => (c.category === "lunch" || c.category === "dinner" ? d === firstNonVeg : d.option === "V1");
            mine
              .sort((a, b) => Number(!a.option.startsWith("V")) - Number(!b.option.startsWith("V")) || cmp(a.option, b.option) || cmp(a.code, b.code))
              .forEach((d) => items.push({ category: c.key, code: d.code, name: d.name, veg: Boolean(d.veg), isDefault: asDefault(d), planKeys: (previewLinks.get(d.id) ?? []).map((l) => l.key) }));
          }
          previews.set(n, items);
        }
      }

      const gaps = new Map<string, Missing[]>();
      for (const w of weeks) gaps.set(w.week_start, await missingMeals(w.week_start, await weekItems(w.id), rules));
      return {
        today,
        cycleStart,
        cycleDays: menuCycleDays,
        todayCycleDay: cycleDay(today, cycleStart, menuCycleDays),
        categories: categories.map(({ key, label }) => ({ key, label })),
        plans,
        weeks: starts.map((weekStart) => ({
          weekStart,
          status: status.get(weekStart) ?? null,
          missing: gaps.get(weekStart) ?? [],
          days: datesOf(weekStart).map((date) => {
            const delivery = isDeliveryDay(fromIso(date), rules);
            const cycle = cycleDay(date, cycleStart, menuCycleDays);
            const items = status.has(weekStart) ? (filled.get(`${weekStart}/${dayKey(date)}`) ?? []) : delivery ? (previews.get(cycle) ?? []) : [];
            return { date, day: dayKey(date), delivery, cycleDay: cycle, items };
          }),
        })),
      };
    },

    /** A draft from the menu cycle, on delivery days only. */
    async fill(weekStart: string, actor: Actor): Promise<FillResult> {
      const [rules, { cycleStart, menuCycleDays }] = await Promise.all([rulesNow(), menuCycle(db, org)]);
      const dates = datesOf(weekStart).filter((date) => isDeliveryDay(fromIso(date), rules));
      if (!dates.length) return { ok: false, code: "no_delivery_days" };
      const weekId = newId("mnw");
      const at = now();
      // One statement a day, a dozen bound values each: far under D1's limits however many dishes a day has.
      // Options sort V1 to V4, then N1 and N2; lunch and dinner default to the first non-vegetarian one. The joins give nothing when the week was not inserted.
      const [inserted] = await atomic(db, () => [
        sql`INSERT INTO menu_weeks (id, created_at, created_by, updated_at, updated_by, organization_id, week_start, food_category, status, order_cutoff)
          VALUES (${weekId}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${weekStart}, 'tiffin', 'draft', ${cutoffAt(dates[0], rules)})
          ON CONFLICT(organization_id, week_start, food_category) DO NOTHING`,
        { onlyIfPreviousChanged: 1 as const, query: audit(actor, "menu_week.fill", weekId, { weekStart, dates }) },
        ...dates.map(
          (date) => sql`INSERT INTO menu_items (id, created_at, created_by, updated_at, updated_by, organization_id, menu_week_id, day_of_week, category_id, meal_time_id, dish_id, is_default, position)
            SELECT 'mni_' || lower(hex(randomblob(6))), ${at}, ${actor.userId}, ${at}, ${actor.userId}, w.organization_id, w.id, ${dayKey(date)}, c.id, coalesce(l.meal_time_id, ''), d.id,
              CASE WHEN c.key IN ('lunch', 'dinner') THEN d.veg = 0 AND row_number() OVER (PARTITION BY c.id, l.meal_time_id, d.veg ORDER BY d.option, d.code) = 1
                ELSE d.option = 'V1' END,
              row_number() OVER (PARTITION BY c.id, l.meal_time_id ORDER BY d.option NOT LIKE 'V%', d.option, d.code) - 1
            FROM menu_weeks w
            JOIN dishes d ON d.organization_id = w.organization_id AND d.active = 1 AND d.cycle_day = ${cycleDay(date, cycleStart, menuCycleDays)}
            JOIN dish_categories c ON c.organization_id = d.organization_id AND c.key = d.category
            LEFT JOIN category_meal_times l ON l.category_id = c.id AND l.organization_id = c.organization_id
              AND (SELECT count(*) FROM category_meal_times x WHERE x.category_id = c.id AND x.organization_id = c.organization_id) > 1
            WHERE w.id = ${weekId} AND w.organization_id = ${org}`,
        ),
      ]);
      return changed(inserted) ? { ok: true } : { ok: false, code: "exists" };
    },

    /**
     * Gives each meal of a filled week that has no dish the plan's own dishes, from today on. A plan whose dishes do not cover
     * the whole cycle repeats them from the start. Only adds: nothing already on the menu is changed.
     */
    async fillGaps(weekStart: string, actor: Actor, planKey?: string): Promise<FillGapsResult> {
      const row = await weekRow(weekStart);
      if (!row) return notFound;
      const [rules, { cycleStart, menuCycleDays }, items, offered, plans] = await Promise.all([
        rulesNow(),
        menuCycle(db, org),
        weekItems(row.id),
        offeredDishes(),
        db.all<{ id: string; key: string; veg_only: number }>(sql`SELECT id, key, veg_only FROM plans WHERE organization_id = ${org}`),
      ]);
      const today = todayIn(rules);
      const mine = (all: Missing[]) => (planKey ? all.filter((m) => m.planKey === planKey) : all);
      const before = mine(await missingMeals(weekStart, items, rules));
      const served = items.map((i) => ({ day: i.day, category: i.category, dishId: i.dishId }));
      const inserts: SQL[] = [];
      const at = now();
      for (const gap of before) {
        if (gap.fix !== "repeat" || gap.date < today) continue;
        const plan = plans.find((p) => p.key === gap.planKey)!;
        const [category, time = ""] = gap.category.split("@");
        const own = offered.filter((d) => d.plan_id === plan.id && d.cooked && d.cycle_day > 0 && d.category === category && vegCheck(Boolean(plan.veg_only), d.veg).ok);
        const day = dayKey(gap.date);
        // A dish added for an earlier plan may already feed this one.
        if (served.some((i) => i.day === day && i.category === gap.category && own.some((d) => d.id === i.dishId))) continue;
        // The plan's own cycle: when the date is past its last day, it starts again from the first.
        const days = [...new Set(own.map((d) => d.cycle_day))].sort((a, b) => a - b);
        const n = cycleDay(gap.date, cycleStart, menuCycleDays);
        const from = days.includes(n) ? n : days[(n - 1) % days.length];
        const vegFirst = category === "lunch" || category === "dinner" ? -1 : 1;
        const dishes = own.filter((d) => d.cycle_day === from).sort((a, b) => vegFirst * (Number(b.veg) - Number(a.veg)) || (a.option < b.option ? -1 : a.option > b.option ? 1 : a.code < b.code ? -1 : 1));
        for (const d of dishes) {
          served.push({ day, category: gap.category, dishId: d.id });
          const here = sql`x.organization_id = c.organization_id AND x.menu_week_id = ${row.id} AND x.day_of_week = ${day} AND x.category_id = c.id AND x.meal_time_id = coalesce(t.id, '')`;
          inserts.push(sql`INSERT INTO menu_items (id, created_at, created_by, updated_at, updated_by, organization_id, menu_week_id, day_of_week, category_id, meal_time_id, dish_id, is_default, position)
            SELECT ${newId("mni")}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, c.organization_id, ${row.id}, ${day}, c.id, coalesce(t.id, ''), ${d.id},
              NOT EXISTS (SELECT 1 FROM menu_items x WHERE ${here} AND x.is_default = 1),
              (SELECT coalesce(max(x.position), -1) + 1 FROM menu_items x WHERE ${here})
            FROM dish_categories c
            LEFT JOIN meal_times t ON t.organization_id = c.organization_id AND t.key = ${time}
            WHERE c.organization_id = ${org} AND c.key = ${category}
            ON CONFLICT(menu_week_id, day_of_week, category_id, meal_time_id, dish_id) DO NOTHING`);
        }
      }
      if (!inserts.length) return { ok: true, added: 0, missing: before };
      await atomic(db, () => [audit(actor, "menu_week.fill_gaps", row.id, { weekStart, dishes: inserts.length }), ...inserts]);
      const after = await weekItems(row.id);
      return { ok: true, added: after.length - items.length, missing: mine(await missingMeals(weekStart, after, rules)) };
    },

    /** The same for one plan, on the week the kitchen is in now. */
    async fillPlanWeek(planKey: string, actor: Actor): Promise<FillGapsResult> {
      return this.fillGaps(mondayOf(todayIn(await rulesNow())), actor, planKey);
    },

    /** Any day of a filled week, delivery day or not, in the dish's own category. */
    async addItem(input: AddItemInput, actor: Actor): Promise<ItemResult> {
      const row = await weekRow(mondayOf(input.date));
      if (!row) return notFound;
      const dish = await dishOf(input.dishId);
      if (!dish?.active) return { ok: false, code: "invalid" };
      const own = (await slots()).filter((s) => s.category === dish.category);
      const slot = own.length > 1 ? own.find((s) => s.key === input.slot) : own[0];
      if (!slot) return { ok: false, code: "invalid" };
      const timeId = own.length > 1
        ? (await db.all<{ id: string }>(sql`SELECT id FROM meal_times WHERE organization_id = ${org} AND key = ${slot.key.split("@")[1]}`))[0]!.id
        : "";
      const id = newId("mni");
      const day = dayKey(input.date);
      const at = now();
      const [inserted] = await atomic(db, () => [
        sql`INSERT INTO menu_items (id, created_at, created_by, updated_at, updated_by, organization_id, menu_week_id, day_of_week, category_id, meal_time_id, dish_id, is_default, position)
          SELECT ${id}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${row.id}, ${day}, ${dish.category_id}, ${timeId}, ${input.dishId}, 0,
            (SELECT coalesce(max(position), -1) + 1 FROM menu_items
              WHERE menu_week_id = ${row.id} AND day_of_week = ${day} AND category_id = ${dish.category_id} AND meal_time_id = ${timeId} AND organization_id = ${org})
          WHERE true
          ON CONFLICT(menu_week_id, day_of_week, category_id, meal_time_id, dish_id) DO NOTHING`,
        { onlyIfPreviousChanged: 1 as const, query: audit(actor, "menu_item.add", id, { date: input.date, dishId: input.dishId }) },
      ]);
      return changed(inserted) ? { ok: true } : { ok: false, code: "duplicate" };
    },

    async removeItem(id: string, actor: Actor): Promise<ItemResult> {
      const item = await itemOf(id);
      if (!item) return notFound;
      const [removed] = await atomic(db, () => [
        sql`DELETE FROM menu_items WHERE id = ${id} AND organization_id = ${org}`,
        { onlyIfPreviousChanged: 1 as const, query: audit(actor, "menu_item.remove", id, { weekStart: item.week_start, day: item.day_of_week, dishId: item.dish_id }) },
      ]);
      return changed(removed) ? { ok: true } : notFound;
    },

    async replaceItem(id: string, dishId: string, actor: Actor): Promise<ItemResult> {
      const item = await itemOf(id);
      if (!item) return notFound;
      const dish = await dishOf(dishId);
      if (!dish?.active || dish.category_id !== item.category_id) return { ok: false, code: "invalid" };
      const at = now();
      const [updated] = await atomic(db, () => [
        sql`UPDATE menu_items SET dish_id = ${dishId}, updated_at = ${at}, updated_by = ${actor.userId}
          WHERE id = ${id} AND organization_id = ${org}
            AND NOT EXISTS (
              SELECT 1 FROM menu_items
              WHERE menu_week_id = ${item.week_id} AND day_of_week = ${item.day_of_week} AND category_id = ${item.category_id} AND meal_time_id = ${item.meal_time_id} AND dish_id = ${dishId} AND organization_id = ${org}
            )`,
        {
          onlyIfPreviousChanged: 1 as const,
          query: audit(actor, "menu_item.replace", id, { weekStart: item.week_start, day: item.day_of_week, from: item.dish_id, to: dishId }),
        },
      ]);
      return changed(updated) ? { ok: true } : { ok: false, code: "duplicate" };
    },

    /** One default per day and category. */
    async setDefault(id: string, actor: Actor): Promise<ItemResult> {
      const item = await itemOf(id);
      if (!item) return notFound;
      const at = now();
      const [updated] = await atomic(db, () => [
        sql`UPDATE menu_items SET is_default = 1, updated_at = ${at}, updated_by = ${actor.userId} WHERE id = ${id} AND organization_id = ${org}`,
        { onlyIfPreviousChanged: 1 as const, query: audit(actor, "menu_item.default", id, { weekStart: item.week_start, day: item.day_of_week, dishId: item.dish_id }) },
        sql`UPDATE menu_items SET is_default = 0, updated_at = ${at}, updated_by = ${actor.userId}
          WHERE menu_week_id = ${item.week_id} AND day_of_week = ${item.day_of_week} AND category_id = ${item.category_id} AND meal_time_id = ${item.meal_time_id} AND id <> ${id}
            AND is_default = 1 AND organization_id = ${org}`,
      ]);
      return changed(updated) ? { ok: true } : notFound;
    },

    async release(weekStart: string, actor: Actor): Promise<ReleaseResult> {
      const row = await weekRow(weekStart);
      if (!row) return notFound;
      if (row.status === "released") return { ok: false, code: "released" };
      const missing = await missingMeals(weekStart, await weekItems(row.id), await rulesNow());
      if (missing.length) return { ok: false, code: "incomplete", missing };
      const at = now();
      const [updated] = await atomic(db, () => [
        sql`UPDATE menu_weeks SET status = 'released', released_at = ${at}, updated_at = ${at}, updated_by = ${actor.userId}
          WHERE id = ${row.id} AND organization_id = ${org} AND status <> 'released'`,
        { onlyIfPreviousChanged: 1 as const, query: audit(actor, "menu_week.release", row.id, { weekStart }) },
      ]);
      return changed(updated) ? { ok: true } : { ok: false, code: "released" };
    },

    /** The dishes that can be added to a category: switched on, and on at least one plan. */
    async dishes(slot: string): Promise<CategoryDish[]> {
      const category = slot.split("@")[0]!;
      const [rows, links] = await Promise.all([
        db.all<{ id: string; code: string; name: string; veg: number; option: string; cycle_day: number }>(
          sql`SELECT id, code, name, veg, option, cycle_day FROM dishes WHERE organization_id = ${org} AND category = ${category} AND active = 1 ORDER BY name COLLATE NOCASE, code`,
        ),
        planLinks(sql`SELECT id FROM dishes WHERE organization_id = ${org} AND category = ${category}`),
      ]);
      return rows.flatMap((r) => {
        const on = links.get(r.id);
        return on ? [{ id: r.id, code: r.code, name: r.name, veg: Boolean(r.veg), option: r.option, cycleDay: r.cycle_day, planKeys: on.map((p) => p.key) }] : [];
      });
    },

    /** The dishes one order gets on a date, as the kitchen list picks them. Null while that week is not released. */
    /** This week as released, narrowed to the plans the customer is on. Null until staff release it. */
    async releasedWeek(customerId: string): Promise<CustomerWeek | null> {
      const rules = await rulesNow();
      const today = todayIn(rules);
      const start = mondayOf(today);
      const week = await weekRow(start);
      if (week?.status !== "released") return null;
      const [items, mine, categories, images] = await Promise.all([
        weekItems(week.id),
        db.all<{ key: string }>(sql`SELECT DISTINCT plan_key AS key FROM orders WHERE organization_id = ${org} AND customer_id = ${customerId} AND status IN ('active', 'paused', 'pending')`),
        slots(),
        db.all<{ id: string; image: string | null }>(sql`SELECT id, image FROM dishes WHERE organization_id = ${org}
          AND id IN (SELECT dish_id FROM menu_items WHERE menu_week_id = ${week.id} AND organization_id = ${org})`),
      ]);
      const image = new Map(images.map((i) => [i.id, i.image]));
      const served = items.filter((i) => i.active && (!mine.length || mine.some((p) => i.planKeys.includes(p.key))));
      const days = datesOf(start)
        .filter((date) => isDeliveryDay(fromIso(date), rules))
        .map((date) => ({
          date,
          meals: categories
            .map((c) => ({ key: c.key, label: c.label, dishes: served.filter((i) => i.day === dayKey(date) && i.category === c.key).map((i) => ({ dishId: i.dishId, name: i.name, veg: i.veg, image: image.get(i.dishId) ?? null })) }))
            .filter((m) => m.dishes.length),
        }));
      return { today, days };
    },

    /** What the public menu shows for a date: the released week's dishes by meal. Null while that week is not released. */
    async publicDay(date: string): Promise<{ key: string; label: string; dishIds: string[] }[] | null> {
      const week = await weekRow(mondayOf(date));
      if (week?.status !== "released") return null;
      const [items, categories] = await Promise.all([weekItems(week.id), slots()]);
      const day = items.filter((i) => i.active && i.day === dayKey(date));
      return categories
        .map((c) => ({ key: c.key, label: c.label, dishIds: day.filter((i) => i.category === c.key).map((i) => i.dishId) }))
        .filter((c) => c.dishIds.length);
    },

    async orderDay(orderId: string, date: string): Promise<OrderDayDish[] | null> {
      const week = await weekRow(mondayOf(date));
      if (week?.status !== "released") return null;
      const [order] = await db.all<{ meals: string; mealSizeId: string; planId: string; vegOnly: number }>(sql`SELECT o.meals, m.id AS mealSizeId, mp.id AS planId, mp.veg_only AS vegOnly
        FROM orders o JOIN meal_sizes m ON m.id = o.meal_size_id AND m.organization_id = o.organization_id
        JOIN plans mp ON mp.id = m.plan_id AND mp.organization_id = m.organization_id
        WHERE o.id = ${orderId} AND o.organization_id = ${org}`);
      if (!order) return null;
      const [items, menu, images, choices] = await Promise.all([
        db.all<SizeItem & { timeLabel: string }>(sql`SELECT i.meal_size_id AS mealSizeId, ${itemSlot} AS category, c.label, i.tu_amount AS tuAmount, c.tu_unit_size AS tuUnitSize, t.key AS time, t.label AS timeLabel FROM meal_size_items i
          JOIN dish_categories c ON c.organization_id = i.organization_id AND c.key = i.category
          JOIN meal_times t ON t.organization_id = i.organization_id AND t.id IN ${itemTimeIds}
          WHERE i.organization_id = ${org} AND i.meal_size_id = ${order.mealSizeId} ORDER BY i.sort_order`),
        weekItems(week.id).then((all) => all.filter((i) => i.day === dayKey(date))),
        db.all<{ id: string; image: string | null }>(sql`SELECT d.id, d.image FROM dishes d WHERE d.organization_id = ${org}
          AND d.id IN (SELECT dish_id FROM menu_items WHERE menu_week_id = ${week.id} AND organization_id = ${org})`),
        choicesOf(week.id, dayKey(date)),
      ]);
      const picked = order.meals.split(",");
      const image = new Map(images.map((i) => [i.id, i.image]));
      // Grams are staff data, so none are worked out here.
      const plan = { id: order.planId, vegOnly: Boolean(order.vegOnly) };
      const choice = choices.get(orderId);
      const option = (d: DayItem): DishOption => ({ dishId: d.dishId, name: d.name, veg: d.veg, image: image.get(d.dishId) ?? null });
      const meals = mealFor(plan, items.filter((i) => picked.includes(i.time)), menu, () => 0, choice);
      // Headed by the meal time the customer picked; the category is named only when two foods share that time.
      const heading = (item: (typeof items)[number]) => (meals.filter((m) => m.dish && m.item.time === item.time).length > 1 ? `${item.timeLabel} · ${item.label}` : item.timeLabel);
      return meals.flatMap(({ item, dish }) =>
        dish ? [{ ...option(dish), key: item.category, category: heading(item), chosen: choice?.get(item.category) === dish.dishId, options: allowedDishes(menu, plan, item.category).map(option) }] : [],
      );
    },

    /**
     * The customer's dish for one meal of one day. The delivery is checked in the same statement, so a choice
     * cannot slip in after the cut-off or onto a paused day.
     */
    async choose(orderId: string, date: string, category: string, dishId: string, actor: Actor): Promise<{ ok: true } | Refused<"not_offered" | "too_late">> {
      const meal = (await this.orderDay(orderId, date))?.find((m) => m.key === category);
      if (!meal?.options.some((o) => o.dishId === dishId)) return { ok: false, code: "not_offered" };
      const week = (await weekRow(mondayOf(date)))!;
      const [key, time] = category.split("@");
      const at = now();
      // Gharka orders have no head count, so every choice is person 1, first pick.
      const logged = { date, meal: meal.category, dish: meal.options.find((o) => o.dishId === dishId)!.name };
      const [res] = await atomic(db, () => [
        sql`INSERT INTO meal_selections (id, created_at, created_by, updated_at, updated_by, organization_id, order_id, menu_week_id, day_of_week, category_id, meal_time_id, person_index, pick_index, dish_id)
          SELECT ${newId("msl")}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${orderId}, ${week.id}, ${dayKey(date)}, c.id,
            coalesce((SELECT id FROM meal_times WHERE organization_id = ${org} AND key = ${time ?? ""}), ''), 1, 1, ${dishId}
          FROM dish_categories c WHERE c.organization_id = ${org} AND c.key = ${key}
            AND EXISTS (SELECT 1 FROM deliveries d WHERE d.organization_id = ${org} AND d.order_id = ${orderId} AND d.date = ${date} AND d.status = 'scheduled' AND d.cutoff_at > ${at})
          ON CONFLICT (order_id, menu_week_id, day_of_week, category_id, meal_time_id, person_index, pick_index)
          DO UPDATE SET dish_id = excluded.dish_id, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
        {
          onlyIfPreviousChanged: 1 as const,
          query: sql`INSERT INTO order_activity (id, created_at, created_by, organization_id, order_id, type, data)
            SELECT ${newId("oac")}, ${at}, ${actor.userId}, ${org}, ${orderId}, 'meal', ${JSON.stringify(logged)}`,
        },
      ]);
      return changed(res) ? { ok: true } : { ok: false, code: "too_late" };
    },

    /** What the kitchen cooks on a date: every scheduled delivery's meals, and a warning for any it cannot serve. */
    async dayList(date?: string): Promise<DayList> {
      const day = date ?? todayIn(await rulesNow());
      const week = await weekRow(mondayOf(day));
      const released = week?.status === "released";
      const due = sql`FROM deliveries dl JOIN orders o ON o.id = dl.order_id AND o.organization_id = dl.organization_id
        WHERE dl.organization_id = ${org} AND dl.date = ${day} AND dl.status = 'scheduled'`;
      const [orders, sizeItems, times, menu, grams, choices] = await Promise.all([
        db.all<Customer & { mealSizeId: string | null; mealPlanId: string | null; mealPlanKey: string | null; vegOnly: number | null }>(
          // The order's saved address when it has one, else the text typed on the order.
          sql`SELECT o.id AS orderId, c.id AS customerId, c.name AS customerName, c.phone, o.plan_key AS planKey, coalesce(p.name, o.plan_key) AS planName, o.tier, coalesce(z.name, '') AS sizeName, o.meals, o.delivery_slot AS deliverySlot,
              coalesce(ca.building || coalesce(', ' || ca.street, '') || coalesce(' (' || ca.instructions || ')', ''), dl.address_text, o.address_text) AS address, ca.area, ca.emirate,
              o.notes, c.dietary,
              m.id AS mealSizeId, mp.id AS mealPlanId, mp.key AS mealPlanKey, mp.veg_only AS vegOnly
            FROM deliveries dl JOIN orders o ON o.id = dl.order_id AND o.organization_id = dl.organization_id
            JOIN customers c ON c.id = o.customer_id AND c.organization_id = o.organization_id
            LEFT JOIN customer_addresses ca ON ca.id = CASE WHEN dl.address_text IS NOT NULL THEN dl.address_id ELSE o.address_id END AND ca.organization_id = o.organization_id
            LEFT JOIN plans p ON p.organization_id = o.organization_id AND p.key = o.plan_key
            LEFT JOIN portion_sizes z ON z.organization_id = o.organization_id AND z.key = o.tier
            LEFT JOIN meal_sizes m ON m.id = o.meal_size_id AND m.organization_id = o.organization_id
            LEFT JOIN plans mp ON mp.id = m.plan_id AND mp.organization_id = m.organization_id
            WHERE dl.organization_id = ${org} AND dl.date = ${day} AND dl.status = 'scheduled'
            ORDER BY c.name COLLATE NOCASE, o.id`,
        ),
        db.all<SizeItem>(sql`SELECT i.meal_size_id AS mealSizeId, ${itemSlot} AS category, ${itemSlotLabel} AS label, i.tu_amount AS tuAmount, c.tu_unit_size AS tuUnitSize, t.key AS time FROM meal_size_items i
          JOIN dish_categories c ON c.organization_id = i.organization_id AND c.key = i.category
          JOIN meal_times t ON t.organization_id = i.organization_id AND t.id IN ${itemTimeIds}
          WHERE i.organization_id = ${org} AND i.meal_size_id IN (SELECT o.meal_size_id ${due}) ORDER BY i.sort_order`),
        db.all<{ key: string; label: string }>(sql`SELECT key, label FROM meal_times WHERE organization_id = ${org}`),
        released ? weekItems(week.id).then((all) => all.filter((i) => i.day === dayKey(day))) : [],
        released
          ? db.all<{ dish_id: string; plan_key: string; grams: number }>(sql`SELECT dish_id, plan_key, sum(grams_m) AS grams FROM recipe_lines
              WHERE organization_id = ${org} AND dish_id IN (SELECT dish_id FROM menu_items WHERE menu_week_id = ${week.id} AND day_of_week = ${dayKey(day)} AND organization_id = ${org})
              GROUP BY dish_id, plan_key`)
          : [],
        released ? choicesOf(week.id, dayKey(day)) : new Map<string, Map<string, string>>(),
      ]);
      const medium = new Map(grams.map((g) => [`${g.dish_id}|${g.plan_key}`, g.grams / 10]));

      const rows: DayRow[] = [];
      const warnings: DayWarning[] = [];
      const totals = new Map<string, DishTotal>();
      for (const { mealSizeId, mealPlanId, mealPlanKey, vegOnly, ...order } of orders) {
        const warn = (reason: DayWarning["reason"], item?: { category: string; label: string }) =>
          warnings.push({ ...order, reason, category: item?.category ?? null, categoryLabel: item?.label ?? null });
        const items = sizeItems.filter((i) => i.mealSizeId === mealSizeId);
        if (!mealPlanId || !items.length) {
          warn("no_meal_size");
          continue;
        }
        if (!released) {
          warn("not_released");
          continue;
        }
        const plan = { id: mealPlanId, vegOnly: Boolean(vegOnly) };
        const picked = order.meals.split(",");
        for (const key of picked) {
          if (!items.some((i) => i.time === key)) warn("no_item", { category: key, label: times.find((t) => t.key === key)?.label ?? key });
        }
        const cooked = items.filter((i) => picked.includes(i.time));
        for (const meal of mealFor(plan, cooked, menu, (dishId) => medium.get(`${dishId}|${mealPlanKey}`) ?? 0, choices.get(order.orderId))) {
          const { item, dish } = meal;
          if (!dish) {
            warn("no_dish", item);
            continue;
          }
          rows.push({ ...order, category: item.category, categoryLabel: item.label, dishId: dish.dishId, code: dish.code, dishName: dish.name, grams: meal.grams });
          const key = `${item.category}|${dish.dishId}`;
          const total = totals.get(key) ?? { dishId: dish.dishId, code: dish.code, name: dish.name, category: item.category, portions: 0, grams: 0 };
          totals.set(key, { ...total, portions: total.portions + 1, grams: round(total.grams + meal.grams, 1) });
        }
      }
      // In the menu's order: by category, then position.
      return { date: day, released, rows, warnings, totals: menu.flatMap((d) => totals.get(`${d.category}|${d.dishId}`) ?? []) };
    },
  };
}
