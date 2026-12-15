import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import * as dishesService from "../dishes.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

let n = 0;
const tag = () => `${Date.now().toString(36)}${(n += 1)}`;

describe("dishes.service.d1", () => {
  it("creates, updates, audits, and soft-deletes a dish", async () => {
    const k = tag();
    const { order } = await seedOrder(h.db, "active");
    const [plan2] = await h.db.insert(s.plans).values({ key: `p2${k}`, name: "Plan 2" } as never).returning();
    const audit = vi.fn(async () => {});

    const created = await dishesService.createDish(
      h.db,
      { name: `Jeera Aloo ${k}`, planId: order.planId, category: "sabzi", kcalPer100g: 150, proteinG: 4.2 },
      { actorId: "usr_staff", audit },
    );
    expect(created).toMatchObject({ name: `Jeera Aloo ${k}`, planId: order.planId, category: "sabzi", kcalPer100g: 150, proteinG: "4.2", active: true });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ entity: "dishes", entityPublicId: created.id, operation: "create" }));

    const updated = await dishesService.updateDish(
      h.db,
      created.id,
      { name: `Jeera Aloo Special ${k}`, planId: plan2!.id, category: "" },
      { actorId: "usr_staff", audit },
    );
    expect(updated).toMatchObject({ name: `Jeera Aloo Special ${k}`, planId: plan2!.id, category: null });
    expect(audit).toHaveBeenLastCalledWith(expect.objectContaining({ entity: "dishes", entityPublicId: created.id, operation: "update" }));

    expect(await dishesService.deleteDish(h.db, created.id, { actorId: "usr_staff", audit })).toBe(1);
    const [gone] = await h.db.select().from(s.dishes).where(eq(s.dishes.id, created.id));
    expect(gone!.active).toBe(false);
  });

  it("blocks duplicate dishes across plans and inactive rows, and rejects unknown plans or dishes", async () => {
    const k = tag();
    const { order } = await seedOrder(h.db, "active");
    const [plan2] = await h.db.insert(s.plans).values({ key: `dup${k}`, name: "Dup Plan" } as never).returning();

    const a = await dishesService.createDish(h.db, { name: `Dal Tadka ${k}`, planId: order.planId });
    await expect(dishesService.createDish(h.db, { name: `Daal Tadka ${k}`, planId: plan2!.id })).rejects.toThrow(/already exists/);

    await dishesService.deleteDish(h.db, a.id);
    await expect(dishesService.createDish(h.db, { name: `Dal Tadka ${k}`, planId: plan2!.id })).rejects.toThrow(/inactive, restore it instead/);

    await expect(dishesService.createDish(h.db, { name: `Fresh ${k}`, planId: "pln_missing" })).rejects.toThrow(/Unknown plan/);
    await expect(dishesService.updateDish(h.db, "dsh_missing", { name: "Nope" })).rejects.toThrow(/Not found/);
    await expect(dishesService.deleteDish(h.db, "dsh_missing")).rejects.toThrow(/Not found/);
  });
});
