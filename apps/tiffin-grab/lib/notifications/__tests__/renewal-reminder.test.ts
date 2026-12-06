import { describe, expect, it } from "vitest";
import { describeCron } from "@/lib/cron/jobs";
import { renewalReminderMessage } from "../renewal-reminder";

const plan = { orderId: 1n, orderPublicId: "ord_1", code: "SUB-ABC123", userId: 1n, customerName: "Asha", mealSize: "Large", lastTiffin: "2026-10-30", planType: "tiffin" as const };

describe("renewalReminderMessage", () => {
  it("5 days out names the date; 1 day out says tomorrow", () => {
    expect(renewalReminderMessage(plan, 5).order.lastTiffinWhen).toBe("on Friday, Oct 30");
    expect(renewalReminderMessage(plan, 1).order.lastTiffinWhen).toBe("tomorrow");
    expect(renewalReminderMessage(plan, 1).title).toBe("Your plan ends tomorrow");
    expect(renewalReminderMessage(plan, 5).order.lastTiffin).toBe("Fri, Oct 30, 2026");
  });

  it("dedupes per plan, per last-tiffin date, per offset", () => {
    expect(renewalReminderMessage(plan, 5).dedupeKey).toBe("renewal:ord_1:2026-10-30:5");
    expect(renewalReminderMessage({ ...plan, lastTiffin: "2026-11-02" }, 5).dedupeKey).toBe("renewal:ord_1:2026-11-02:5");
  });

  it("fills the template fields", () => {
    expect(renewalReminderMessage(plan, 5).order).toMatchObject({ code: "SUB-ABC123", customerName: "Asha", mealSize: "Large" });
    expect(renewalReminderMessage({ ...plan, customerName: null, mealSize: null }, 5).order).toMatchObject({ customerName: "there", mealSize: "tiffin" });
  });

  it("words a meal plan by its meals", () => {
    expect(renewalReminderMessage(plan, 1)).toMatchObject({ title: "Your plan ends tomorrow", body: "Renew in one tap to keep your tiffins coming." });
    const meals = renewalReminderMessage({ ...plan, planType: "healthy" as const, mealSize: null }, 1);
    expect(meals).toMatchObject({ title: "Your plan ends tomorrow", body: "Renew to keep your meals coming." });
    expect(meals.order.mealSize).toBe("meal");
  });
  it("a meal plan's reminder uses the meal event, the mode and no 'tiffin'", () => {
    const m = renewalReminderMessage({ ...plan, planType: "healthy" as const }, 5);
    expect(m.event).toBe("order_renewal_reminder_meals");
    expect(m.order).toMatchObject({ mode: "healthy" });
    expect(m.body).toBe("Renew to keep your meals coming.");
    expect(`${m.title} ${m.body}`).not.toMatch(/tiffin/i);
  });
  it("the Indian reminder is unchanged", () => {
    const m = renewalReminderMessage(plan, 5);
    expect(m.event).toBe("order_renewal_reminder");
    expect(m.order).not.toHaveProperty("mode");
    expect(m.body).toBe("Renew in one tap to keep your tiffins coming.");
  });

  it("runs at 9 AM Toronto", () => {
    expect(describeCron("0 13 * * *", "America/Toronto", Date.parse("2026-10-23T07:00:00Z"))).toBe("Daily 9:00 AM");
  });
});
