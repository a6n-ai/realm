import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { getDiscountPolicyD1 } from "./settings.d1";
import {
  getLeadAssignmentD1, getProvinceTaxesD1, getReferralSettingsD1, getSupportHoursD1,
  setDiscountPolicyD1, setLeadAssignmentD1, setProvinceTaxesD1, setReferralSettingsD1, setSupportHoursD1,
} from "./config.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

describe("one-key settings twins", () => {
  it("start at their defaults with no app row", async () => {
    expect(await getProvinceTaxesD1(h.db)).toEqual({});
    expect(await getReferralSettingsD1(h.db)).toEqual({ mode: "flat", referrerValue: 0, friendValue: 0, maxPerReferrer: null });
    expect((await getSupportHoursD1(h.db)).days).toHaveLength(7);
    expect((await getLeadAssignmentD1(h.db)).strategy).toBe("round_robin");
  });

  it("refuse bad input and store nothing", async () => {
    await expect(setProvinceTaxesD1(h.db, { ON: [{ name: " ", ratePct: 13 }] })).rejects.toThrow(/needs a name/);
    await expect(setProvinceTaxesD1(h.db, { ON: [{ name: "HST", ratePct: 130 }] })).rejects.toThrow(/between 0 and 100/);
    await expect(setReferralSettingsD1(h.db, { mode: "pct", referrerValue: 150, friendValue: 0, maxPerReferrer: null })).rejects.toThrow(/percent/);
    await expect(setSupportHoursD1(h.db, { days: [null, { open: "17:00", close: "09:00" }], replyWithinHours: null })).rejects.toThrow(/closing time/);
    expect(await getProvinceTaxesD1(h.db)).toEqual({});
  });

  it("write and read back, and legacy creator strategy reads as round robin", async () => {
    await setProvinceTaxesD1(h.db, { ON: [{ name: "HST", ratePct: 13 }] });
    expect(await getProvinceTaxesD1(h.db)).toEqual({ ON: [{ name: "HST", ratePct: 13 }] });

    await setReferralSettingsD1(h.db, { mode: "flat", referrerValue: 500, friendValue: 300, maxPerReferrer: 5 });
    expect(await getReferralSettingsD1(h.db)).toEqual({ mode: "flat", referrerValue: 500, friendValue: 300, maxPerReferrer: 5 });

    await setLeadAssignmentD1(h.db, { strategy: "creator", perSource: { web: "creator" }, cursor: {} });
    const la = await getLeadAssignmentD1(h.db);
    expect(la.strategy).toBe("round_robin");
    expect(la.perSource.web).toBe("round_robin");

    const hours = { days: [null, { open: "09:00", close: "17:00" }, null, null, null, null, null], replyWithinHours: 4 };
    await setSupportHoursD1(h.db, hours);
    expect((await getSupportHoursD1(h.db)).replyWithinHours).toBe(4);

    const dp = await getDiscountPolicyD1(h.db);
    await setDiscountPolicyD1(h.db, { ...dp, enabledKinds: [] });
    expect((await getDiscountPolicyD1(h.db)).enabledKinds).toEqual([]);
  });
});
