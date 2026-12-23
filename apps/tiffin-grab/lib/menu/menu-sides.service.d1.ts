import { ValidationError } from "@foundry/commons";
import { and, eq, ne } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import type { MealItemRole } from "@/lib/menu/side-rules.pure";
import { commit, guard } from "./batch.d1";

export type SideRole = Exclude<MealItemRole, "main">;

export type SideSlot = {
  category: string;
  categoryLabel: string;
  role: SideRole;
  meals: string[];
  defaultSource: string | null;
};

export type DaySide = {
  day: DayOfWeek;
  category: string;
  role: SideRole;
  source: { kind: "category"; key: string } | { kind: "dish"; dishPublicId: string };
};

export type DaySideValue = null | { kind: "category"; key: string } | { kind: "dish"; dishPublicId: string };

const isSideRole = (role: string): role is SideRole => role === "side_1" || role === "side_2";

async function categoryId(db: Db, key: string): Promise<string> {
  const [row] = await db.select({ id: s.dishCategories.id }).from(s.dishCategories).where(eq(s.dishCategories.key, key)).limit(1);
  if (!row) throw new ValidationError(`Unknown category: ${key}`);
  return row.id;
}

async function weekId(db: Db, id: string): Promise<string> {
  const [row] = await db.select({ id: s.menuWeeks.id }).from(s.menuWeeks).where(eq(s.menuWeeks.id, id)).limit(1);
  if (!row) throw new ValidationError("Week not found");
  return row.id;
}

/** Every side role an active standard meal uses, with its meals and standing source. */
export async function sideSlots(db: Db): Promise<SideSlot[]> {
  const [rows, defaults, cats] = await Promise.all([
    db
      .select({ category: s.mealSizeItems.category, role: s.mealSizeItems.role, meal: s.mealSizes.name, tu: s.mealSizeItems.tuAmount })
      .from(s.mealSizeItems)
      .innerJoin(s.mealSizes, eq(s.mealSizes.id, s.mealSizeItems.mealSizeId))
      .where(and(eq(s.mealSizes.active, true), eq(s.mealSizes.custom, false), ne(s.mealSizeItems.role, "main"))),
    db
      .select({ categoryId: s.menuSideDefaults.categoryId, role: s.menuSideDefaults.role, sourceCategoryId: s.menuSideDefaults.sourceCategoryId })
      .from(s.menuSideDefaults),
    db
      .select({ id: s.dishCategories.id, key: s.dishCategories.key, label: s.dishCategories.label, tuUnitSize: s.dishCategories.tuUnitSize, tuUnitLabel: s.dishCategories.tuUnitLabel })
      .from(s.dishCategories),
  ]);
  const catByKey = new Map(cats.map((c) => [c.key, c]));
  const keyById = new Map(cats.map((c) => [c.id, c.key]));
  const defaultFor = new Map(defaults.map((d) => [`${keyById.get(d.categoryId ?? "")}:${d.role}`, keyById.get(d.sourceCategoryId ?? "") ?? null]));
  const slots = new Map<string, SideSlot>();
  for (const r of rows) {
    if (!isSideRole(r.role)) continue;
    const cat = catByKey.get(r.category);
    if (!cat) continue;
    const key = `${r.category}:${r.role}`;
    const slot = slots.get(key) ?? { category: r.category, categoryLabel: cat.label, role: r.role, meals: [], defaultSource: defaultFor.get(key) ?? null };
    const oz = Math.round(Number(r.tu) * Number(cat.tuUnitSize));
    const meal = `${r.meal} (${oz}${cat.tuUnitLabel})`;
    if (!slot.meals.includes(meal)) slot.meals.push(meal);
    slots.set(key, slot);
  }
  return [...slots.values()].sort((a, b) => a.category.localeCompare(b.category) || a.role.localeCompare(b.role));
}

export async function daySides(db: Db, menuWeekId: string): Promise<DaySide[]> {
  const id = await weekId(db, menuWeekId);
  const [rows, cats] = await Promise.all([
    db
      .select({
        day: s.menuDaySides.dayOfWeek,
        role: s.menuDaySides.role,
        categoryId: s.menuDaySides.categoryId,
        sourceCategoryId: s.menuDaySides.sourceCategoryId,
        dishPublicId: s.dishes.id,
      })
      .from(s.menuDaySides)
      .leftJoin(s.dishes, eq(s.dishes.id, s.menuDaySides.dishId))
      .where(eq(s.menuDaySides.menuWeekId, id)),
    db.select({ id: s.dishCategories.id, key: s.dishCategories.key }).from(s.dishCategories),
  ]);
  const keys = new Map(cats.map((c) => [c.id, c.key]));
  return rows.flatMap((r) => {
    if (!isSideRole(r.role)) return [];
    const category = keys.get(r.categoryId ?? "");
    if (!category) return [];
    const source =
      r.sourceCategoryId != null
        ? { kind: "category" as const, key: keys.get(r.sourceCategoryId)! }
        : { kind: "dish" as const, dishPublicId: r.dishPublicId! };
    return [{ day: r.day as DayOfWeek, category, role: r.role, source }];
  });
}

/** The standing source for a side role; null removes it (the side repeats the main). */
export async function setDefault(
  db: Db,
  input: { category: string; role: SideRole; source: string | null },
  actorId: string | null = null,
  now = Date.now(),
): Promise<void> {
  const cat = await categoryId(db, input.category);
  if (input.source == null) {
    await db.delete(s.menuSideDefaults).where(and(eq(s.menuSideDefaults.categoryId, cat), eq(s.menuSideDefaults.role, input.role)));
    return;
  }
  const source = await categoryId(db, input.source);
  await commit(
    db,
    [
      guard("EXISTS (SELECT 1 FROM dish_categories WHERE id = ?) AND EXISTS (SELECT 1 FROM dish_categories WHERE id = ?)", [cat, source]),
      db
        .insert(s.menuSideDefaults)
        .values({ categoryId: cat, role: input.role, sourceCategoryId: source, createdBy: actorId, updatedBy: actorId } as never)
        .onConflictDoUpdate({
          target: [s.menuSideDefaults.categoryId, s.menuSideDefaults.role],
          set: { sourceCategoryId: source, updatedBy: actorId, updatedAt: now },
        }),
    ],
    () => new ValidationError("Unknown category"),
  );
}

/** One day's side: another category, one dish, or null to follow the standing default. */
export async function setDay(
  db: Db,
  input: { weekId: string; day: DayOfWeek; category: string; role: SideRole; value: DaySideValue },
  actorId: string | null = null,
  now = Date.now(),
): Promise<void> {
  const [week, cat] = await Promise.all([weekId(db, input.weekId), categoryId(db, input.category)]);
  const where = and(
    eq(s.menuDaySides.menuWeekId, week),
    eq(s.menuDaySides.dayOfWeek, input.day),
    eq(s.menuDaySides.categoryId, cat),
    eq(s.menuDaySides.role, input.role),
  );
  if (input.value == null) {
    await db.delete(s.menuDaySides).where(where);
    return;
  }
  let sourceCategoryId: string | null = null;
  let dishId: string | null = null;
  if (input.value.kind === "category") {
    sourceCategoryId = await categoryId(db, input.value.key);
  } else {
    const [d] = await db.select({ id: s.dishes.id }).from(s.dishes).where(eq(s.dishes.id, input.value.dishPublicId)).limit(1);
    if (!d) throw new ValidationError("Dish not found");
    dishId = d.id;
  }
  await commit(
    db,
    [
      guard("EXISTS (SELECT 1 FROM menu_weeks WHERE id = ?) AND EXISTS (SELECT 1 FROM dish_categories WHERE id = ?)", [week, cat]),
      db
        .insert(s.menuDaySides)
        .values({ menuWeekId: week, dayOfWeek: input.day, categoryId: cat, role: input.role, sourceCategoryId, dishId, createdBy: actorId, updatedBy: actorId } as never)
        .onConflictDoUpdate({
          target: [s.menuDaySides.menuWeekId, s.menuDaySides.dayOfWeek, s.menuDaySides.categoryId, s.menuDaySides.role],
          set: { sourceCategoryId, dishId, updatedBy: actorId, updatedAt: now },
        }),
    ],
    () => new ValidationError("Week not found"),
  );
}
