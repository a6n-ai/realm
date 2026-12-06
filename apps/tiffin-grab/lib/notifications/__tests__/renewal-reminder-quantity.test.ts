import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { like } from "drizzle-orm";
import { db } from "@/db/client";
import { notificationOutbox } from "@/db/schema";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));
const { sendRenewalReminderNow } = await import("../renewal-reminder");
const { paidMealDelivery, resetQuantity } = await import("../../menu/__tests__/quantity-fixtures");

const clear = async () => {
  await db.delete(notificationOutbox).where(like(notificationOutbox.dedupeKey, "renewal:%"));
  await resetQuantity();
};

describe("renewal reminder for a meal plan", () => {
  beforeEach(clear);
  afterAll(clear);

  it("goes out under the plan's brand with meal wording", async () => {
    const { order } = await paidMealDelivery();
    expect(await sendRenewalReminderNow(order.publicId)).toBe("sent");
    const rows = await db.select().from(notificationOutbox).where(like(notificationOutbox.dedupeKey, `renewal:${order.publicId}:%`));
    const sent = JSON.stringify(rows, (_, v) => (typeof v === "bigint" ? String(v) : v));
    expect(sent).toContain('"brand":"healthgrab"');
    expect(sent).toContain("keep your meals coming");
  });
});
