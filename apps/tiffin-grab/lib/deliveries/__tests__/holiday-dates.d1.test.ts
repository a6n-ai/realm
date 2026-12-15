import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ValidationError } from "@foundry/commons";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { assertStartNotHoliday, holidayForOrderDate, upcomingHolidays } from "../holiday-dates.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

describe("holiday-dates.d1", () => {
  it("loads upcoming holidays scoped to an organization, resolves order dates, and blocks closed starts", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    const [hPast, hOn, hLater] = await h.db.insert(s.holidays).values([
      { organizationId: a.org.id, date: "2030-03-01", name: "Old" },
      { organizationId: a.org.id, date: "2030-03-10", name: "Spring Day" },
      { organizationId: a.org.id, date: "2030-03-20", name: "Equinox" },
      { organizationId: b.org.id, date: "2030-03-15", name: "Other Org" },
    ] as never).returning();

    expect(await upcomingHolidays(h.db, null, "2030-03-10")).toEqual(new Map());
    const map = await upcomingHolidays(h.db, a.org.id, "2030-03-10");
    expect([...map.keys()].sort()).toEqual(["2030-03-10", "2030-03-20"]);
    expect(map.get("2030-03-10")).toEqual({ id: hOn!.id, date: "2030-03-10", name: "Spring Day" });
    expect(map.has(hPast!.date)).toBe(false);
    expect(map.has("2030-03-15")).toBe(false);

    expect(await holidayForOrderDate(h.db, a.order.id, "2030-03-20")).toEqual({ id: hLater!.id, date: "2030-03-20", name: "Equinox" });
    expect(await holidayForOrderDate(h.db, a.order.id, "2030-03-15")).toBeNull();
    expect(await holidayForOrderDate(h.db, "ord_missing", "2030-03-20")).toBeNull();

    await expect(assertStartNotHoliday(h.db, a.org.id, "2030-03-10")).rejects.toThrow(ValidationError);
    await expect(assertStartNotHoliday(h.db, a.org.id, "2030-03-10")).rejects.toThrow(/Spring Day/);
    await expect(assertStartNotHoliday(h.db, a.org.id, "2030-03-11")).resolves.toBeUndefined();
    await expect(assertStartNotHoliday(h.db, null, "2030-03-10")).resolves.toBeUndefined();
  });
});
