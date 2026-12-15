// D1 sibling of menu-reminder.ts. Only the Relay path is ported: reminders are marketing notices queued to relay_outbox, one batch per slice of
// recipients, deduped by key so pressing the button twice sends once. `ensureMenuReminder` seeds the system campaign row staff see on the
// campaigns page; the Relay send path renders its copy from the event (relay/render.ts), not from that row. Dropped: the engine runSystemCampaign path.
// Keys are `menu_reminder:<category>:<runKey>:<userId>` (the PG ones embedded the local campaign's id, which does not exist here), so a week that
// was already reminded under the old keys can be reminded once more the first time it is pressed after the move.
//
// Authorization is required: every entry point takes `actor.visible` and reaches only weeks and customers of those organizations.
import { NotFoundError, ValidationError } from "@foundry/commons";
import { and, eq, isNull, sql } from "drizzle-orm";
import { render } from "react-email";
import * as s from "@/db/d1/schema";
import { foodCategoryRef, templateFor } from "@/lib/catalog/food-category-ref.d1";
import { MENU_REMINDER, MENU_REMINDER_MEALS } from "@/emails/transactional";
import { ensureSystemCampaign } from "./engine/system-campaign.d1";
import type { Db } from "@/db/d1/client";
import type { PlanType } from "@/db/schema/enums";
import { siteForPlanType } from "@/lib/brand";
import { TEMPLATES } from "@/lib/catalog/templates";
import { formatDateOnly } from "@/lib/format/datetime";
import { commit } from "@/lib/menu/batch.d1";
import { sentKeysWithPrefix } from "@/lib/notifications/dedupe-prefix.d1";
import { noticeStatementsD1 } from "@/lib/notifications/enqueue.d1";
import { assertCustomerVisible } from "@/lib/tenant/customer-scope.d1";
import { noVisibleOrgs, type Visible } from "@/lib/tenant/org-scope.d1";

export const MENU_REMINDER_KEY = "menu_reminder";
const SLICE = 50;

export type MenuReminderEffects = {
  /** The app origin the reminder links to (/me/deliveries). */
  baseUrl: string;
  now?: number;
  signal?: () => Promise<void>;
};
export type Actor = { visible: Visible };

const orgFilter = (column: string, visible: Visible) =>
  visible === "all" ? sql`1 = 1` : noVisibleOrgs(visible) ? sql`1 = 0` : sql`${sql.raw(column)} in (select value from json_each(${JSON.stringify(visible)}))`;

/** The template of a food category key; an unknown key reads as Indian, as the column default does. */
export async function templateForD1(db: Db, key: string): Promise<PlanType> {
  const [row] = await db.all<{ template: PlanType }>(sql`select template from food_categories where key = ${key}`);
  return row?.template ?? (key === "healthy" ? "healthy" : "tiffin");
}

/** Customers with a running plan (in one category, or any when omitted) in a visible organization: the people who have meals to pick. */
export async function activeCustomers(db: Db, visible: Visible, foodCategory?: string): Promise<{ userId: string; name: string | null }[]> {
  if (noVisibleOrgs(visible)) return [];
  return db.all<{ userId: string; name: string | null }>(sql`
    select distinct u.id as userId, u.name as name from users u join orders o on o.user_id = u.id join plans p on p.id = o.plan_id
    where o.status in ('active', 'paused') and u.status = 'active' and ${orgFilter("o.organization_id", visible)}
      ${foodCategory ? sql`and p.food_category = ${foodCategory}` : sql``}`);
}

async function releasedWeek(db: Db, visible: Visible, weekId: string | undefined, foodCategory?: string) {
  const [week] = await db.all<{ weekStart: string; foodCategory: string }>(sql`
    select week_start as weekStart, food_category as foodCategory from menu_weeks
    where status = 'released' and ${orgFilter("organization_id", visible)}
      ${weekId ? sql`and id = ${weekId}` : foodCategory ? sql`and food_category = ${foodCategory}` : sql``}
    order by week_start desc limit 1`);
  if (!week) throw new ValidationError(weekId ? "Release this week before sending a reminder" : "No menu week is released yet");
  return week;
}

/** Queues the reminder for each recipient not already reminded under this run. `visible` was checked by the caller that chose the recipients. */
export async function runMenuReminder(
  db: Db,
  input: { foodCategory: string; weekStart: string; runKey: string; recipients: { userId: string; name: string | null }[] },
  fx: MenuReminderEffects,
): Promise<{ queued: number }> {
  const template = await templateForD1(db, input.foodCategory);
  const url = new URL("/me/deliveries", fx.baseUrl).toString();
  const data = {
    weekLabel: formatDateOnly(input.weekStart, { mode: "long" }), url, brand: siteForPlanType(template),
    // The event stays one key; `meals` tells the renderer which copy.
    ...(TEMPLATES[template].ordering === "quantity" && { meals: true }),
  };
  const prefix = `${MENU_REMINDER_KEY}:${input.foodCategory}:${input.runKey}:`;
  const sent = await sentKeysWithPrefix(db, prefix);
  const todo = input.recipients.filter((r) => !sent.has(`${prefix}${r.userId}`));
  const now = fx.now ?? Date.now();
  for (let i = 0; i < todo.length; i += SLICE) {
    const slice = todo.slice(i, i + SLICE);
    const users = await db.all<{ id: string; email: string | null; phone: string | null; notifyEmail: number | null; locale: string | null }>(sql`
      select id, email, phone, notify_email as notifyEmail, locale from users where id in (${sql.join(slice.map((r) => sql`${r.userId}`), sql`, `)})`);
    const byId = new Map(users.map((u) => [u.id, { ...u, notifyEmail: u.notifyEmail == null ? null : !!u.notifyEmail }]));
    const stmts = [];
    for (const r of slice) {
      const user = byId.get(r.userId);
      if (!user) continue;
      stmts.push(...(await noticeStatementsD1(db, { event: MENU_REMINDER_KEY, recipientId: r.userId, kind: "marketing", title: "", body: "", data, dedupeKey: `${prefix}${r.userId}` }, { now, user })));
    }
    await commit(db, stmts, () => new Error("unreachable"));
  }
  if (todo.length) await fx.signal?.();
  return { queued: todo.length };
}

/** Bulk send for a released week of a visible organization. Once per customer per week, however often it is pressed. */
export async function sendMenuReminderForWeek(db: Db, actor: Actor, weekId: string, fx: MenuReminderEffects) {
  const { weekStart, foodCategory } = await releasedWeek(db, actor.visible, weekId);
  return runMenuReminder(db, { foodCategory, weekStart, runKey: `week:${weekStart}`, recipients: await activeCustomers(db, actor.visible, foodCategory) }, fx);
}

/**
 * One customer, latest released week of one category. Staff press this deliberately, so it always sends (no per-week dedupe), but still never
 * to a suppressed address (Relay drops those). The customer and the week must both be in `actor.visible`.
 */
export async function sendMenuReminderToCustomer(db: Db, actor: Actor, userId: string, foodCategory: string, fx: MenuReminderEffects) {
  await assertCustomerVisible(db, userId, actor.visible);
  const { weekStart } = await releasedWeek(db, actor.visible, undefined, foodCategory);
  const [u] = await db.all<{ userId: string; name: string | null }>(sql`select id as userId, name from users where id = ${userId}`);
  if (!u) throw new NotFoundError("Customer not found");
  return runMenuReminder(db, { foodCategory, weekStart, runKey: `manual:${fx.now ?? Date.now()}`, recipients: [u] }, fx);
}

/** A customer with plans in several food categories gets one reminder per category; a category with no released week is skipped. */
export async function sendMenuRemindersToCustomer(db: Db, actor: Actor, userId: string, fx: MenuReminderEffects) {
  await assertCustomerVisible(db, userId, actor.visible);
  const rows = await db.all<{ foodCategory: string }>(sql`
    select distinct p.food_category as foodCategory from orders o join plans p on p.id = o.plan_id
    where o.user_id = ${userId} and o.status in ('active', 'paused') and ${orgFilter("o.organization_id", actor.visible)}`);
  const types = rows.map((r) => r.foodCategory);
  let queued = 0;
  let firstError: unknown;
  for (const t of types.length ? types : ["tiffin"]) {
    try {
      queued += (await sendMenuReminderToCustomer(db, actor, userId, t, fx)).queued;
    } catch (e) {
      firstError ??= e;
    }
  }
  if (firstError && queued === 0) throw firstError;
  return { queued };
}

/** One system campaign per category; the email event (template) stays MENU_REMINDER_KEY. */
export const menuReminderCampaignKey = (foodCategory: string) => (foodCategory === "tiffin" ? MENU_REMINDER_KEY : `${MENU_REMINDER_KEY}:${foodCategory}`);

export async function renderMenuReminder(meals = false) {
  const copy = meals ? MENU_REMINDER_MEALS : MENU_REMINDER;
  return {
    subject: copy.subject,
    html: await render(copy.element),
    text: await render(copy.element, { plainText: true }),
  };
}

// Seeded once from the shared email design; after that staff edit the copy on the campaign page.
export async function ensureMenuReminder(db: Db, foodCategory = "tiffin") {
  const name = (await foodCategoryRef(db)).find((c) => c.key === foodCategory)?.name ?? foodCategory;
  const template = await templateFor(db, foodCategory);
  const brand = siteForPlanType(template);
  const seeded = await ensureSystemCampaign(db, {
    key: menuReminderCampaignKey(foodCategory),
    name: foodCategory === "tiffin" ? "Weekly menu reminder" : `Weekly ${name} menu reminder`,
    channels: ["email"],
    content: [{ channel: "email", locale: "en", ...(await renderMenuReminder(TEMPLATES[template].ordering === "quantity")) }],
  });
  // Seeded campaigns are already "sent", so a brand change is refused later. Only an unset brand is filled, so an admin's choice stands.
  if (brand !== "tiffingrab") {
    await db.update(s.campaign).set({ brand } as never).where(and(eq(s.campaign.id, seeded.id), isNull(s.campaign.brand)));
  }
  return seeded;
}
