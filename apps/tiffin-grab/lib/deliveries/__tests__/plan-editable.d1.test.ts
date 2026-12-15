import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ValidationError } from "@foundry/commons";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import { assertPlanEditable, isPlanClosed } from "../plan-editable.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

describe("plan-editable.d1", () => {
  it("isPlanClosed flags missing, cancelled, and completed orders", () => {
    expect(isPlanClosed(undefined)).toBe(true);
    expect(isPlanClosed({ status: "cancelled" })).toBe(true);
    expect(isPlanClosed({ status: "completed" })).toBe(true);
    expect(isPlanClosed({ status: "active" })).toBe(false);
    expect(isPlanClosed({ status: "pending" })).toBe(false);
  });

  it("assertPlanEditable returns editable orders and throws ValidationError with the caller message otherwise", async () => {
    const active = await seedOrder(h.db, "active");
    const cancelled = await seedOrder(h.db, "cancelled");
    const completed = await seedOrder(h.db, "completed");

    expect((await assertPlanEditable(h.db, active.order.id, "Locked")).id).toBe(active.order.id);
    await expect(assertPlanEditable(h.db, cancelled.order.id, "Plan cancelled")).rejects.toThrow(new ValidationError("Plan cancelled"));
    await expect(assertPlanEditable(h.db, completed.order.id, "Plan completed")).rejects.toThrow(new ValidationError("Plan completed"));
    await expect(assertPlanEditable(h.db, "ord_missing", "Order missing")).rejects.toThrow(new ValidationError("Order missing"));
  });
});
