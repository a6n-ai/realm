import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, ne } from "drizzle-orm";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));

const { db } = await import("@/db/client");
const { auditLog, dishes, dishCategories, menuItems, menuWeeks, organization } = await import("@/db/schema");
const { attachDishToPlans, attachAllCategoriesToPlans, testPlanId } = await import("@/db/test-helpers");
const { menuService } = await import("../menu.service");

async function reset() {
  await db.delete(auditLog);
  await db.delete(menuItems);
  await db.delete(menuWeeks);
  await db.delete(dishes);
  // Do NOT delete the seeded categories: menu_items.category_id references them, and other
  // suites place dishes in rice/roti/etc. Hide them instead, leave only sabzi enabled, and
  // afterAll switches them all back on.
  await db
    .insert(dishCategories)
    .values({ key: "sabzi", label: "Sabzi", enabled: true, selectable: true, sortOrder: 1 })
    .onConflictDoNothing();
  await db.update(dishCategories).set({ enabled: false }).where(ne(dishCategories.key, "sabzi"));
  await db.update(dishCategories).set({ enabled: true, selectable: true }).where(eq(dishCategories.key, "sabzi"));
  await attachAllCategoriesToPlans();
}

describe("menuService (integration)", () => {
  beforeEach(reset);
  // Restore every seeded category for the suites that run next.
  afterAll(async () => {
    await reset();
    await db.update(dishCategories).set({ enabled: true });
  });

  it("upsertWeek is one row per weekStart — a week serves every plan", async () => {
    const a = await menuService.upsertWeek({ weekStart: "2099-01-05", foodCategory: "tiffin" });
    const again = await menuService.upsertWeek({ weekStart: "2099-01-05", foodCategory: "tiffin" });
    expect(again.publicId).toBe(a.publicId);
    expect(await db.select().from(menuWeeks)).toHaveLength(1);
  });

  it("lists and copies within one category only", async () => {
    const indian = await menuService.upsertWeek({ weekStart: "2099-02-02", foodCategory: "tiffin" });
    const health = await menuService.upsertWeek({ weekStart: "2099-02-01", foodCategory: "healthy" });
    expect((await menuService.listWeeks("tiffin")).map((w) => w.publicId)).toEqual([indian.publicId]);
    expect((await menuService.listWeeks("healthy")).map((w) => w.publicId)).toEqual([health.publicId]);
    expect((await menuService.listWeekMenus("healthy")).map((w) => w.publicId)).toEqual([health.publicId]);
    await expect(menuService.copyWeek({ fromWeekId: indian.publicId, toWeekId: health.publicId })).rejects.toThrow("same category");
  });

  it("addItem validates the category against the enabled categories", async () => {
    const [d] = await db.insert(dishes).values({ planId: await testPlanId(), name: "Paneer"}).returning();
    await attachDishToPlans(d.id);
    const w = await menuService.upsertWeek({ weekStart: "2099-01-12", foodCategory: "tiffin" });
    await expect(menuService.addItem({ menuWeekId: w.publicId, dayOfWeek: "mon", slot: "dinner", dishId: d.publicId, position: 0 })).rejects.toThrow();
    const ok = await menuService.addItem({ menuWeekId: w.publicId, dayOfWeek: "mon", slot: "sabzi", dishId: d.publicId, position: 0 });
    expect(ok).toBeTruthy();
  });

  it("reorderItems writes position; getPublishedWeek returns released items ordered", async () => {
    const [d1] = await db.insert(dishes).values({ planId: await testPlanId(), name: "Paneer"}).returning();
    await attachDishToPlans(d1.id);
    const [d2] = await db.insert(dishes).values({ planId: await testPlanId(), name: "Dal"}).returning();
    await attachDishToPlans(d2.id);
    const w = await menuService.upsertWeek({ weekStart: "2099-01-19", foodCategory: "tiffin" });
    const i1 = await menuService.addItem({ menuWeekId: w.publicId, dayOfWeek: "mon", slot: "sabzi", dishId: d1.publicId, position: 0 });
    const i2 = await menuService.addItem({ menuWeekId: w.publicId, dayOfWeek: "mon", slot: "sabzi", dishId: d2.publicId, position: 1 });
    await menuService.reorderItems({ menuWeekId: w.publicId, dayOfWeek: "mon", slot: "sabzi", orderedItemIds: [i2!.publicId, i1!.publicId] });

    expect(await menuService.getPublishedWeek("tiffin", "2099-01-19")).toBeNull();
    await menuService.markReady(w.publicId);
    await menuService.release(w.publicId);
    const pub = await menuService.getPublishedWeek("tiffin", "2099-01-19");
    expect(pub!.weekStart).toBe("2099-01-19");
    expect(pub!.slots.map((s) => s.key)).toEqual(["sabzi"]);
    const mon = pub!.items.filter((x) => x.dayOfWeek === "mon").sort((a, b) => a.position - b.position);
    expect(mon.map((x) => x.dishName)).toEqual(["Dal", "Paneer"]);
  });

  it("refuses to release a draft: it has to be marked ready first", async () => {
    const w = await menuService.upsertWeek({ weekStart: "2099-07-06", foodCategory: "tiffin" });
    await expect(menuService.release(w.publicId)).rejects.toThrow("Mark the menu ready before releasing it");
    await menuService.markReady(w.publicId);
    await menuService.release(w.publicId);
    expect((await menuService.getReleasedWeek("2099-07-06", "tiffin"))?.publicId).toBe(w.publicId);
  });

  it("getReleasedWeek / getReleasedWeeks only return exact released weekStarts", async () => {
    const draft = await menuService.upsertWeek({ weekStart: "2099-05-04", foodCategory: "tiffin" });
    const released = await menuService.upsertWeek({ weekStart: "2099-05-11", foodCategory: "tiffin" });
    await menuService.markReady(released.publicId);
    await menuService.release(released.publicId);

    expect(await menuService.getReleasedWeek("2099-05-04", "tiffin")).toBeNull(); // draft
    expect(await menuService.getReleasedWeek("2099-05-18", "tiffin")).toBeNull(); // missing
    const one = await menuService.getReleasedWeek("2099-05-11", "tiffin");
    expect(one).toMatchObject({ publicId: released.publicId, weekStart: "2099-05-11" });

    // getPublishedWeek("tiffin", weekStart) shares the same exact gate
    expect(await menuService.getPublishedWeek("tiffin", "2099-05-04")).toBeNull();
    expect((await menuService.getPublishedWeek("tiffin", "2099-05-11"))?.weekStart).toBe("2099-05-11");

    const batch = await menuService.getReleasedWeeks(["2099-05-04", "2099-05-11", "2099-05-18"], "tiffin");
    expect(batch.map((w) => w.weekStart)).toEqual(["2099-05-11"]);
    void draft;
  });

  it("getPublishedWeek scopes by organizationId: brand org succeeds, unknown org fails closed", async () => {
    const [d] = await db.insert(dishes).values({ planId: await testPlanId(), name: "Paneer"}).returning();
    await attachDishToPlans(d.id);
    const w = await menuService.upsertWeek({ weekStart: "2099-06-01", foodCategory: "tiffin" });
    await menuService.addItem({ menuWeekId: w.publicId, dayOfWeek: "mon", slot: "sabzi", dishId: d.publicId, position: 0 });
    await menuService.markReady(w.publicId);
    await menuService.release(w.publicId);

    // No organizationId — existing unscoped behavior, untouched.
    expect((await menuService.getPublishedWeek("tiffin", "2099-06-01"))?.weekStart).toBe("2099-06-01");

    // Other suites delete organizations, so don't assume the seeded brand org survived.
    let [brandOrg] = await db.select({ id: organization.id }).from(organization).where(eq(organization.clientCode, "TG")).limit(1);
    brandOrg ??= (
      await db.insert(organization).values({ name: "Tiffin Grab", clientCode: "TG", parentOrganizationId: null }).returning({ id: organization.id })
    )[0];
    expect(brandOrg).toBeTruthy();
    expect((await menuService.getPublishedWeek("tiffin", "2099-06-01", brandOrg!.id))?.weekStart).toBe("2099-06-01");

    // Resolved org id matches no organization row — fails closed (null), never
    // falls through to the unscoped data above.
    expect(await menuService.getPublishedWeek("tiffin", "2099-06-01", "org_does_not_exist")).toBeNull();
  });

  it("listWeeks returns every week newest-first with item counts", async () => {
    const [d] = await db.insert(dishes).values({ planId: await testPlanId(), name: "Paneer"}).returning();
    await attachDishToPlans(d.id);
    const older = await menuService.upsertWeek({ weekStart: "2099-03-02", foodCategory: "tiffin" });
    const newer = await menuService.upsertWeek({ weekStart: "2099-03-09", foodCategory: "tiffin" });
    await menuService.addItem({ menuWeekId: newer.publicId, dayOfWeek: "mon", slot: "sabzi", dishId: d.publicId, position: 0 });

    const weeks = await menuService.listWeeks("tiffin");
    expect(weeks.map((w) => w.weekStart)).toEqual(["2099-03-09", "2099-03-02"]); // newest first
    expect(weeks.find((w) => w.publicId === newer.publicId)!.itemCount).toBe(1);
    expect(weeks.find((w) => w.publicId === older.publicId)!.itemCount).toBe(0);
  });

  it("listWeekMenus returns each week's items + enabled categories", async () => {
    const [d] = await db.insert(dishes).values({ planId: await testPlanId(), name: "Paneer"}).returning();
    await attachDishToPlans(d.id);
    const w = await menuService.upsertWeek({ weekStart: "2099-04-06", foodCategory: "tiffin" });
    await menuService.addItem({ menuWeekId: w.publicId, dayOfWeek: "mon", slot: "sabzi", dishId: d.publicId, position: 0 });

    const menus = await menuService.listWeekMenus("tiffin");
    const wk = menus.find((m) => m.publicId === w.publicId)!;
    expect(wk.slots.map((s) => s.key)).toEqual(["sabzi"]);
    expect(wk.items).toHaveLength(1);
    expect(wk.items[0]).toMatchObject({ dayOfWeek: "mon", slot: "sabzi", dishName: "Paneer"});
  });
});
