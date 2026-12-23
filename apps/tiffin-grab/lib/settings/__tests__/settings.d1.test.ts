import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { APP_DEFAULTS } from "@/db/schema/app-defaults";
import { getAppSettingsD1, getDiscountPolicyD1, getPaymentConfigD1, loadCoinConfigD1 } from "../settings.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

const NOW = Date.UTC(2029, 11, 1, 12); // Saturday, noon UTC

describe("settings on D1", () => {
  it("an empty database reads the defaults; policy and payment config default too", async () => {
    const st = await getAppSettingsD1(h.db, NOW);
    expect(st).toMatchObject({ currency: APP_DEFAULTS.currency, cutoffChanges: [], weeklyCutoffs: {} });
    expect(st.cutoffHour).toBe(st.baseCutoffHour);
    expect((await getPaymentConfigD1(h.db)).methods).toEqual([]);
    const policy = await getDiscountPolicyD1(h.db);
    expect(policy.enabledKinds.length).toBeGreaterThan(0);
    expect(policy.repDaily.enabled).toBe(false);
    await expect(loadCoinConfigD1(h.db)).rejects.toThrow(`No coin rate for ${APP_DEFAULTS.currency}`);
  });

  it("reads the stored row: cutoff change for tomorrow, weekly cutoff, partial discount policy, caps and the newest coin rate", async () => {
    await h.db.insert(s.app).values({ timezone: "UTC", cutoffHour: 17, currency: "CAD", maxCoinPctOfSubtotal: 50, maxCoinRedeemPctOfBalance: 80, discountPolicy: { enabledKinds: ["first_order"] } } as never);
    await h.db.insert(s.cutoffChanges).values({ fromDate: "2029-12-02", untilDate: "2029-12-03", hour: 12 } as never);
    await h.db.insert(s.foodCategories).values({ key: "wk", name: "Weekly", template: "healthy", cutoffWeekday: "thu", cutoffHour: 9 } as never);
    await h.db.insert(s.coinRate).values({ currency: "CAD", valuePerCoin: "0.0100", createdAt: NOW - 1000 } as never);
    await h.db.insert(s.coinRate).values({ currency: "CAD", valuePerCoin: "0.0200", createdAt: NOW } as never);
    const st = await getAppSettingsD1(h.db, NOW);
    expect(st).toMatchObject({ baseCutoffHour: 17, cutoffHour: 12, standingCutoffHour: 17, weeklyCutoffs: { wk: { weekday: "thu", hour: 9 } } });
    expect(await getDiscountPolicyD1(h.db)).toMatchObject({ enabledKinds: ["first_order"], repDaily: { enabled: false, codeValidityHours: 48 } });
    expect(await loadCoinConfigD1(h.db)).toEqual({ rate: 0.02, maxPct: 50, maxRedeemPctOfBalance: 80 });
    expect(await loadCoinConfigD1(h.db, "CAD")).toMatchObject({ rate: 0.02 });
  });
});
