import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { and, desc, eq, isNull } from "drizzle-orm";
import { ensureSystemCampaign, runSystemCampaign, type EnqueueInput } from "@relay/engine";
import { ValidationError } from "@foundry/commons";
import { db } from "@/db/client";
import { menuWeeks, orders, plans, users } from "@/db/schema";
import { foodCategoryRef, templateFor } from "@/lib/catalog/food-category-ref";
import { RUNNING } from "@/lib/orders/status";
import { orderStatusIn } from "@/lib/orders/status-sql";
import { activeCustomers } from "./active-customers";
import { formatDateOnly } from "@/lib/format/datetime";
import { campaign } from "@/db/schema/notifications";
import { notificationTables, usersRef } from "./tables";
import { signalOutbox } from "./outbox-signal";
import { render } from "react-email";
import { MENU_REMINDER, MENU_REMINDER_MEALS } from "@/emails/transactional";
import { TEMPLATES } from "@/lib/catalog/templates";
import { siteForPlanType } from "@/lib/brand";
import { DEFAULT_ORIGIN, campaignBaseUrl, emailViaRelay } from "@/lib/runtime/env";
import { enqueueViaRelay } from "@/lib/relay/enqueue";
import { sentKeysWithPrefix } from "@/lib/relay/delivery-state";

// The engine types hide the opt-in brand column (db/schema/notifications.ts builds the tables with brand: true).
const campaignBrand = (campaign as unknown as { brand: AnyPgColumn }).brand;

export const MENU_REMINDER_KEY = "menu_reminder";
/** One system campaign per category; the email event (template) stays MENU_REMINDER_KEY. */
export const menuReminderCampaignKey = (foodCategory: string) => (foodCategory === "tiffin" ? MENU_REMINDER_KEY : `${MENU_REMINDER_KEY}:${foodCategory}`);

// Seeded once from the shared email design; after that staff edit the copy on
// the campaign page. It names no dishes, so the same email works every week.
export async function ensureMenuReminder(foodCategory = "tiffin") {
  const name = (await foodCategoryRef()).find((c) => c.key === foodCategory)?.name ?? foodCategory;
  const template = await templateFor(foodCategory);
  const brand = siteForPlanType(template);
  const seeded = await ensureSystemCampaign(
    { db, tables: notificationTables },
    {
      key: menuReminderCampaignKey(foodCategory),
      name: foodCategory === "tiffin" ? "Weekly menu reminder" : `Weekly ${name} menu reminder`,
      channels: ["email"],
      content: [{ channel: "email", locale: "en", ...(await renderMenuReminder(TEMPLATES[template].ordering === "quantity")) }],
    },
  );
  // Seeded campaigns are already "sent", so setCampaignBrand refuses them. Only an unset brand is filled, so an admin's choice stands.
  if (brand !== "tiffingrab") {
    await db.update(campaign).set({ brand } as never).where(and(eq(campaign.id, seeded.id), isNull(campaignBrand)));
  }
  return seeded;
}

export async function renderMenuReminder(meals = false) {
  const copy = meals ? MENU_REMINDER_MEALS : MENU_REMINDER;
  return {
    subject: copy.subject,
    html: await render(copy.element),
    text: await render(copy.element, { plainText: true }),
  };
}

async function releasedWeek(weekPublicId: string | undefined, foodCategory?: string) {
  const [week] = await db
    .select({ weekStart: menuWeeks.weekStart, foodCategory: menuWeeks.foodCategory })
    .from(menuWeeks)
    .where(
      weekPublicId
        ? and(eq(menuWeeks.publicId, weekPublicId), eq(menuWeeks.status, "released"))
        : and(eq(menuWeeks.status, "released"), foodCategory ? eq(menuWeeks.foodCategory, foodCategory) : undefined),
    )
    .orderBy(desc(menuWeeks.weekStart))
    .limit(1);
  if (!week) throw new ValidationError(weekPublicId ? "Release this week before sending a reminder" : "No menu week is released yet");
  return week;
}

export async function runMenuReminder(foodCategory: string, weekStart: string, runKey: string, recipients: { userId: bigint; name: string | null }[]) {
  const base = campaignBaseUrl() ?? "";
  const url = new URL("/me/deliveries", base || DEFAULT_ORIGIN).toString();
  const vars = { weekLabel: formatDateOnly(weekStart, { mode: "long" }), url };
  const template = await templateFor(foodCategory);
  const brand = siteForPlanType(template);
  if (emailViaRelay()) {
    // Relay path: the code copy renders in forward.ts. The key is the engine's own (cmp:<campaign>:<runKey>:<user>, +":email"
    // from planOutboxRows), so a recipient the engine already reminded this run is skipped and Relay dedupes the rest.
    const { publicId } = await ensureMenuReminder(foodCategory);
    const prefix = `cmp:${publicId}:${runKey}:`;
    const sent = await sentKeysWithPrefix(prefix);
    const inputs: EnqueueInput[] = recipients
      .filter((r) => !sent.has(`${prefix}${r.userId}`))
      .map((r) => ({
        event: MENU_REMINDER_KEY,
        kind: "marketing",
        channels: ["email"],
        recipientId: r.userId,
        title: "",
        body: "",
        // The event stays one key; `meals` tells the renderer which copy.
        data: { ...vars, brand, ...(TEMPLATES[template].ordering === "quantity" && { meals: true }) },
        dedupeKey: `${prefix}${r.userId}`,
      }));
    await db.transaction((tx) => enqueueViaRelay(tx, inputs));
    await signalOutbox();
    // enqueueViaRelay does not report counts; Relay drops suppressed addresses after this.
    return { queued: inputs.length };
  }
  await ensureMenuReminder(foodCategory);
  const result = await runSystemCampaign({ db, tables: notificationTables, users: usersRef }, menuReminderCampaignKey(foodCategory), {
    runKey,
    recipients,
    href: url,
    vars,
  });
  if ("error" in result) throw new ValidationError(result.error);
  await signalOutbox();
  return result;
}

/** Bulk send for a released week. Once per customer per week, however often it is pressed. */
export async function sendMenuReminderForWeek(weekPublicId: string) {
  const { weekStart, foodCategory } = await releasedWeek(weekPublicId);
  return runMenuReminder(foodCategory, weekStart, `week:${weekStart}`, await activeCustomers(foodCategory));
}

/**
 * One customer, latest released week of one category. Staff press this deliberately, so it
 * always sends (no per-week dedupe) — but still never to an unsubscribed or
 * bounced address.
 */
export async function sendMenuReminderToCustomer(userPublicId: string, foodCategory: string) {
  const { weekStart } = await releasedWeek(undefined, foodCategory);
  const [u] = await db
    .select({ userId: users.id, name: users.name })
    .from(users)
    .where(eq(users.publicId, userPublicId));
  if (!u) throw new ValidationError("Customer not found");
  return runMenuReminder(foodCategory, weekStart, `manual:${Date.now()}`, [u]);
}

/** A customer with plans in several food categories gets one reminder per category; a category with no released week is skipped. */
export async function sendMenuRemindersToCustomer(userPublicId: string) {
  const rows = await db
    .selectDistinct({ foodCategory: plans.foodCategory })
    .from(orders)
    .innerJoin(users, eq(users.id, orders.userId))
    .innerJoin(plans, eq(plans.id, orders.planId))
    .where(and(eq(users.publicId, userPublicId), orderStatusIn(RUNNING)));
  const types = rows.map((r) => r.foodCategory);
  let queued = 0;
  let firstError: unknown;
  for (const t of types.length ? types : ["tiffin"]) {
    try {
      queued += (await sendMenuReminderToCustomer(userPublicId, t)).queued;
    } catch (e) {
      firstError ??= e;
    }
  }
  if (firstError && queued === 0) throw firstError;
  return { queued };
}
