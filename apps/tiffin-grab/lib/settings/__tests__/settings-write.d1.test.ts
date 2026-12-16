import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { getAppSettingsD1, getDefaultCountrySettingD1, getPauseDefaultsSettingD1, readCutoffSettingsD1, saveGeneralSettingsD1 } from "../settings.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

describe("settings writes on D1", () => {
  it("creates the app row on first save, then updates it, and validates", async () => {
    await saveGeneralSettingsD1(h.db, { timezone: "America/Edmonton", cutoffHour: 18, maxDiscountPct: 15 }, null);
    let s = await getAppSettingsD1(h.db);
    expect(s).toMatchObject({ timezone: "America/Edmonton", baseCutoffHour: 18, maxDiscountPct: 15 });
    await saveGeneralSettingsD1(h.db, { defaultCountry: "CA", defaultMaxPauses: 3, defaultMaxPauseDaysTotal: null }, null);
    s = await getAppSettingsD1(h.db);
    expect(s.timezone).toBe("America/Edmonton");
    expect(await getDefaultCountrySettingD1(h.db)).toBe("CA");
    expect(await getPauseDefaultsSettingD1(h.db)).toEqual({ defaultMaxPauses: 3, defaultMaxPauseDaysTotal: null, defaultMaxPauseStretchDays: null });
    expect((await readCutoffSettingsD1(h.db)).baseCutoffHour).toBe(18);
    await expect(saveGeneralSettingsD1(h.db, { minTiffinsPerWeek: 6, maxTiffinsPerWeek: 3 })).rejects.toThrow(/Tiffins per week/);
    await expect(saveGeneralSettingsD1(h.db, { maxDiscountPct: 101 })).rejects.toThrow(/Max discount/);
  });
});
