import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import { loadBuilderInputsD1, withFirstStart } from "../builder-inputs.d1";
import { trialFrom } from "../builder-inputs.pure";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  h = await openD1();
});
afterAll(async () => {
  await h.close();
});

describe("builder-inputs.d1", () => {
  it("loads the catalog, today and holidays for a visitor, with trial off by default", async () => {
    await seedOrder(h.db, "active");
    const now = Date.UTC(2026, 11, 20, 12);
    const out = await loadBuilderInputsD1(h.db, null, now);
    expect(out.client.plans.length).toBeGreaterThan(0);
    expect(out.today).toBeInstanceOf(Date);
    expect(Array.isArray(out.holidayDates)).toBe(true);
    expect(out.trial).toBeNull();
    expect(out.popular).toBeTypeOf("object");
    const plan = out.client.plans[0]!;
    const picked = withFirstStart(out.client, { planKey: plan.key } as never, out.today, null, []);
    expect(picked).toBeTruthy();
  });

  it("offers a trial only with a day cap and weekdays", () => {
    expect(trialFrom({ maxDays: 3, weekdays: [1, 3] } as never)).toEqual({ maxDays: 3, weekdays: [1, 3] });
    expect(trialFrom({ maxDays: null, weekdays: [1] } as never)).toBeNull();
    expect(trialFrom({ maxDays: 3, weekdays: [] } as never)).toBeNull();
  });
});
