import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { ZERO_ASSUMPTIONS } from "../profitability";
import { getProfitabilityAssumptions, setProfitabilityAssumptions } from "../profitability-settings.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

describe("profitability-settings.d1", () => {
  it("returns defaults when no app row exists, writes and updates assumptions, and rejects oversized values", async () => {
    expect(await getProfitabilityAssumptions(h.db)).toEqual(ZERO_ASSUMPTIONS);

    await setProfitabilityAssumptions(h.db, {
      driverCostPerTiffin: 2.5,
      otherCostPerTiffin: 0.75,
      marketingMonthly: 500,
      salaryMonthly: 3000,
      otherMonthly: 200,
      targetMarginPct: 30,
      minMarginPct: 10,
    });
    expect(await getProfitabilityAssumptions(h.db)).toEqual({
      driverCostPerTiffin: 2.5,
      otherCostPerTiffin: 0.75,
      marketingMonthly: 500,
      salaryMonthly: 3000,
      otherMonthly: 200,
      targetMarginPct: 30,
      minMarginPct: 10,
    });

    await setProfitabilityAssumptions(h.db, {
      driverCostPerTiffin: 3,
      otherCostPerTiffin: 1,
      marketingMonthly: 600,
      salaryMonthly: 3500,
      otherMonthly: 250,
      targetMarginPct: 28,
      minMarginPct: 5,
    });
    expect(await getProfitabilityAssumptions(h.db)).toMatchObject({
      driverCostPerTiffin: 3,
      marketingMonthly: 600,
      targetMarginPct: 28,
    });

    await expect(
      setProfitabilityAssumptions(h.db, { ...ZERO_ASSUMPTIONS, marketingMonthly: 1_000_001 }),
    ).rejects.toThrow("marketingMonthly is too large");
  });
});
