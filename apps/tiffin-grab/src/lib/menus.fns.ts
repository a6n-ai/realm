import { addDaysIso, todayInZone } from "@foundry/commons/util/dates";
import { createServerFn } from "@tanstack/react-start";
import { notFound } from "next/navigation";
import { z } from "zod";
import type { Slot } from "@/app/(dashboard)/dashboard/menus/menu-grid";
import { can } from "@/lib/auth/guards";
import { foodCategoryRef, templateFor } from "@/lib/catalog/food-category-ref";
import { TEMPLATES } from "@/lib/catalog/templates";
import { requestNow } from "@/lib/dates/request-now";
import { WEEK_DAYS } from "@/lib/deliveries/schedule/delivery-days";
import { maxQtyBySlot } from "@/lib/menu/category-hint";
import { dishCategoriesService } from "@/lib/menu/dish-categories.service";
import { getMealTypes } from "@/lib/menu/meal-types-settings";
import { menuSidesService } from "@/lib/menu/menu-sides.service";
import { menuService } from "@/lib/menu/menu.service";
import { getAppSettings } from "@/lib/settings";
import { guard } from "./guarded";

export const loadMenus = createServerFn({ method: "GET" })
  .validator((raw: unknown) => z.object({ category: z.string().optional() }).parse(raw))
  .handler(async ({ data }) => {
    await guard({ menu: ["read"] });
    const categories = (await foodCategoryRef()).map((c) => ({ key: c.key, name: c.active ? c.name : `${c.name} (off)`, template: c.template }));
    const current = categories.find((c) => c.key === data.category) ?? categories.find((c) => c.key === "tiffin") ?? categories[0];
    const foodCategory = current?.key ?? "tiffin";
    const canEdit = await can({ menu: ["write"] });
    const [{ timezone }, weeks] = await Promise.all([getAppSettings(), menuService.listWeekMenus(foodCategory)]);

    const today = todayInZone(timezone, requestNow());
    const currentId = weeks.find((w) => w.weekStart <= today && today <= addDaysIso(w.weekStart, 6))?.publicId;
    const nextStart = weeks.filter((w) => w.weekStart > today).map((w) => w.weekStart).sort()[0];
    const upcomingId = weeks.find((w) => w.weekStart === nextStart)?.publicId;
    // This week and the next come first; the rest follow newest first, as the service returns them.
    const pinned = [currentId, upcomingId].filter(Boolean) as string[];
    const ordered = [...weeks.filter((w) => pinned.includes(w.publicId)).sort((a, b) => a.weekStart.localeCompare(b.weekStart)), ...weeks.filter((w) => !pinned.includes(w.publicId))];

    return {
      categories: categories.map((c) => ({ key: c.key, name: c.name })),
      foodCategory,
      template: current?.template ?? ("tiffin" as const),
      canEdit,
      currentId: currentId ?? null,
      upcomingId: upcomingId ?? null,
      weeks: ordered.map((w) => ({ publicId: w.publicId, weekStart: w.weekStart, status: w.status, releasedAt: w.releasedAt, itemCount: w.itemCount })),
    };
  });

export const loadMenuWeek = createServerFn({ method: "GET" })
  .validator((raw: unknown) => String(raw))
  .handler(async ({ data: weekPublicId }) => {
    await guard({ menu: ["read"] });
    const canEdit = await can({ menu: ["write"] });
    const result = await menuService.weekWithItems(weekPublicId);
    // A menu id that names nothing is a 404, not an empty builder.
    if (!result.week) notFound();
    const { foodCategory, weekStart, status } = result.week;

    if (!canEdit) {
      const [dishes, byId] = await Promise.all([menuService.activeDishes(foodCategory), menuService.dishPublicIds()]);
      const nameByPublicId = new Map(dishes.map((d) => [d.id, d.name]));
      const days = WEEK_DAYS.map((day) => ({
        day,
        names: result.items
          .filter((i) => i.dayOfWeek === day)
          .flatMap((i) => {
            const id = byId.get(i.dishId);
            return id ? [nameByPublicId.get(id) ?? "Inactive dish"] : [];
          }),
      }));
      return { weekStart, status, days, builder: null };
    }

    const template = TEMPLATES[await templateFor(foodCategory)];
    const quantity = template.ordering === "quantity";
    const [mealTypes, activeDishes, weeks, categories, planRows, sizeItemRows, problems, byId] = await Promise.all([
      getMealTypes(),
      menuService.activeDishes(foodCategory),
      menuService.listWeekMenus(foodCategory),
      dishCategoriesService.enabledCategories(),
      menuService.activePlans(foodCategory),
      menuService.activeSizeItems(foodCategory),
      status === "released" ? Promise.resolve([]) : menuService.releaseProblems(weekPublicId),
      menuService.dishPublicIds(),
    ]);
    const week = { id: result.week.publicId, weekStart, status, updatedAt: result.week.updatedAt };
    const planPublicById = new Map(planRows.map((p) => [p.id, p.publicId]));
    const categoryByKey = new Map(categories.map((c) => [c.key, c]));
    const planByPublicId = new Map(planRows.map((p) => [p.publicId, p]));

    // One slot per (category, plan) pair present in an active meal size's composition, the same source
    // releaseProblems checks, so the grid asks for exactly what a release would flag as missing.
    const slotMap = new Map<string, Slot>();
    for (const row of sizeItemRows) {
      const planPublicId = planPublicById.get(row.planId);
      const category = categoryByKey.get(row.category);
      const plan = planPublicId ? planByPublicId.get(planPublicId) : undefined;
      if (!planPublicId || !category || !plan) continue;
      const key = `${row.category}|${planPublicId}`;
      if (!slotMap.has(key)) {
        slotMap.set(key, { key, categoryKey: category.key, categoryLabel: category.label, selectable: category.selectable, sortOrder: category.sortOrder, planPublicId, planName: plan.name });
      }
    }
    // Side dishes: the day's dishes (any category) the side can take, by weekday.
    const [sideSlots, daySides] = await Promise.all([menuSidesService.sideSlots(), menuSidesService.daySides(week.id)]);

    return {
      weekStart,
      status,
      days: null,
      builder: {
        mealType: mealTypes.tiffin,
        slots: [...slotMap.values()].sort((a, b) => a.sortOrder - b.sortOrder || a.planName.localeCompare(b.planName)),
        plans: planRows.map((p) => ({ publicId: p.publicId, name: p.name })),
        categoryCounts: maxQtyBySlot(sizeItemRows, planPublicById),
        dishes: activeDishes,
        week,
        items: result.items.flatMap((i) => {
          const dishId = byId.get(i.dishId);
          return dishId ? [{ id: i.publicId, dayOfWeek: i.dayOfWeek, slot: i.slot, dishId, position: i.position, isDefault: i.isDefault }] : [];
        }),
        copySources: weeks.filter((w) => w.publicId !== week.id && w.itemCount > 0).map((w) => ({ id: w.publicId, weekStart: w.weekStart })),
        problems,
        days: quantity ? [template.weekStartDay] : undefined,
        quantity,
        sides: quantity ? undefined : { weekId: week.id, slots: sideSlots, categories: categories.map((c) => ({ key: c.key, label: c.label })), daySides },
      },
    };
  });
