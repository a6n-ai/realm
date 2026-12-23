import { and, asc, eq, isNull, or } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { healthDishPhoto, parseDishDescription, type HealthDish } from "./health-dishes.pure";

/** Every active Health dish a client sees: its own plus the shared ones. */
export async function loadHealthDishesD1(db: Db, orgId: string | null): Promise<HealthDish[]> {
  const rows = await db
    .select({ publicId: s.dishes.id, name: s.dishes.name, description: s.dishes.description, image: s.dishes.image, kcal: s.dishes.kcalPer100g, protein: s.dishes.proteinG, carbs: s.dishes.carbsG, fat: s.dishes.fatG })
    .from(s.dishes)
    .innerJoin(s.plans, eq(s.plans.id, s.dishes.planId))
    .where(and(eq(s.plans.foodCategory, "healthy"), eq(s.plans.active, true), eq(s.dishes.active, true), orgId ? or(isNull(s.dishes.organizationId), eq(s.dishes.organizationId, orgId)) : undefined))
    .orderBy(asc(s.dishes.id));
  return rows.map((r) => ({ id: r.publicId, name: r.name, photo: healthDishPhoto(r.image, r.name), ...parseDishDescription(r.description, r) }));
}
