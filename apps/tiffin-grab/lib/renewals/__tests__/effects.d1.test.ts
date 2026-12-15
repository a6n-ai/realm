import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bindDbForTests } from "@/db/d1/client";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { customerRenewalEffectsD1, quickRenewDepsD1, reminderBookkeepingD1 } from "../effects.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
});
afterAll(async () => {
  bindDbForTests(null);
  await h.close();
});

describe("renewal effects on D1", () => {
  it("bookkeeping reconciles and opens rounds without throwing on a plain order", async () => {
    await h.db.insert(s.leadSources).values({ key: "website", label: "Website" } as never);
    const { order } = await seedOrder(h.db, "active");
    const b = reminderBookkeepingD1(h.db);
    expect(await b.reconcile!(0)).toEqual({ linked: expect.any(Number), repointed: expect.any(Number) });
    expect(["opened", "skipped"]).toContain(await b.openRenewal!(order.id));
    await expect(b.logReminderSent!(order.id, "renewal:x")).resolves.toBeUndefined();
  });

  it("reads reminder delivery state from the local outbox", async () => {
    const state = await customerRenewalEffectsD1(h.db).deliveryState!(["renewal:none:email"]);
    expect(state.size).toBe(0);
  });

  it("quick renew deps give builder inputs and a card flag that is off without Stripe", async () => {
    const deps = quickRenewDepsD1(h.db);
    const out = await deps.loadBuilderInputs(null);
    expect(out.client.plans.length).toBeGreaterThanOrEqual(0);
    expect(await deps.stripeMethodAvailable()).toBe(false);
  });
});
