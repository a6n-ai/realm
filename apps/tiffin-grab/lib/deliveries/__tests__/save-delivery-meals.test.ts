import { beforeEach, describe, expect, it, vi } from "vitest";

// Everything past the input check is mocked, so these tests run the real check in saveDeliveryMeals.
const m = vi.hoisted(() => ({ saveMeals: vi.fn(async () => {}), canManage: vi.fn(async () => {}) }));
vi.mock("@/db/d1/client", () => {
  const chain = { from: () => chain, innerJoin: () => chain, where: () => chain, limit: async () => [{ publicId: "ord_1" }] };
  return { db: { select: () => chain } };
});
vi.mock("@/lib/revalidate", () => ({ revalidateOrder: vi.fn() }));
vi.mock("@/lib/web/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/services/session-user.d1", () => ({ currentUserId: async () => "usr_1" }));
vi.mock("@/lib/auth/guards.d1", () => ({ requirePermission: vi.fn() }));
vi.mock("@/lib/wire/order-access.d1", () => ({
  assertCanManageDelivery: m.canManage, assertCanManageOrder: vi.fn(), assertOrderUnlocked: vi.fn(), callerIsStaff: async () => false,
}));
vi.mock("@/lib/wire/deliveries.d1", () => ({ saveMeals: m.saveMeals }));
vi.mock("@/lib/wire/pause.d1", () => ({}));
vi.mock("@/lib/wire/settings.d1", () => ({}));
vi.mock("@/lib/wire/orders.d1", () => ({ ordersService: {} }));

import { saveDeliveryMeals } from "../customer-actions";

const REFUSED = "Send a list of dishes and meal counts";

describe("saveDeliveryMeals", () => {
  beforeEach(() => vi.clearAllMocks());

  it("saves the picks the meal count sheet sends", async () => {
    const picks = [{ dishId: "dsh_chana", quantity: 3 }, { dishId: "dsh_rajma", quantity: 1 }];
    expect(await saveDeliveryMeals("del_1", picks)).toEqual({ ok: true });
    expect(m.canManage).toHaveBeenCalledWith("del_1");
    expect(m.saveMeals).toHaveBeenCalledWith("del_1", picks, { id: "usr_1", staffAfterCutoff: false });
  });

  it.each([
    ["not a list", "dsh_chana"],
    ["a pick with no dish", [{ quantity: 1 }]],
    ["a count that isn't a number", [{ dishId: "dsh_chana", quantity: "1" }]],
    ["an empty entry", [null]],
    ["more than 100 picks", Array.from({ length: 101 }, (_, i) => ({ dishId: `dsh_${i}`, quantity: 0 }))],
  ])("refuses %s", async (_name, picks) => {
    expect(await saveDeliveryMeals("del_1", picks as never)).toMatchObject({ error: REFUSED });
    expect(m.saveMeals).not.toHaveBeenCalled();
  });
});
