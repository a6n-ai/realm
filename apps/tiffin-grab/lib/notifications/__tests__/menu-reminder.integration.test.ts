import { afterEach, describe, expect, it, vi } from "vitest";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { eq, inArray } from "drizzle-orm";
import { runSystemCampaign, suppress } from "@relay/engine";
import { db } from "@/db/client";
import { messageSuppression, notificationOutbox, relayOutbox, users } from "@/db/schema";
import { campaign, campaignContent } from "@/db/schema/notifications";
import { notificationTables, usersRef } from "@/lib/notifications/tables";
import { ensureMenuReminder, MENU_REMINDER_KEY, renderMenuReminder, runMenuReminder } from "@/lib/notifications/menu-reminder";
import { renderRelayEmail } from "@/lib/relay/render";

const MARK = "menu-reminder-int";
const created: bigint[] = [];
const deps = { db, tables: notificationTables, users: usersRef };

async function makeUser(email: string): Promise<bigint> {
  const [u] = await db.insert(users).values({ name: MARK, email, role: "user", status: "active" }).returning({ id: users.id });
  created.push(u.id);
  return u.id;
}

const rowsFor = (id: bigint) =>
  db.select({ id: notificationOutbox.id }).from(notificationOutbox).where(eq(notificationOutbox.recipientId, id));

afterEach(async () => {
  vi.unstubAllEnvs();
  await db.delete(notificationOutbox).where(inArray(notificationOutbox.recipientId, created));
  await db.delete(relayOutbox).where(inArray(relayOutbox.recipientId, created));
  await db.delete(messageSuppression).where(eq(messageSuppression.address, `${MARK}-b@example.test`));
  await db.delete(users).where(inArray(users.id, created));
  created.length = 0;
});

describe("weekly menu reminder (system campaign)", () => {
  it("sends once per customer per week, again next week, and always for a manual run", async () => {
    await ensureMenuReminder();
    const id = await makeUser(`${MARK}-a@example.test`);
    const recipients = [{ userId: id, name: "A" }];

    expect(await runSystemCampaign(deps, MENU_REMINDER_KEY, { runKey: "week:2099-01-05", recipients })).toEqual({ queued: 1 });
    // Pressed again the same week: nobody is mailed twice.
    expect(await runSystemCampaign(deps, MENU_REMINDER_KEY, { runKey: "week:2099-01-05", recipients })).toEqual({ queued: 0 });
    expect(await runSystemCampaign(deps, MENU_REMINDER_KEY, { runKey: "week:2099-01-12", recipients })).toEqual({ queued: 1 });
    expect(await runSystemCampaign(deps, MENU_REMINDER_KEY, { runKey: "manual:1", recipients })).toEqual({ queued: 1 });
    expect(await rowsFor(id)).toHaveLength(3);
  });

  it("skips an unsubscribed address", async () => {
    await ensureMenuReminder();
    const id = await makeUser(`${MARK}-b@example.test`);
    await suppress(db, notificationTables, { address: `${MARK}-b@example.test`, channel: "email", reason: "unsubscribe", scope: "marketing" });
    const r = await runSystemCampaign(deps, MENU_REMINDER_KEY, { runKey: "week:2099-01-05", recipients: [{ userId: id }] });
    expect(r).toEqual({ queued: 0 });
    expect(await rowsFor(id)).toHaveLength(0);
  });

  it("with EMAIL_VIA_RELAY on, queues marketing mail in relay_outbox under the same run key", async () => {
    vi.stubEnv("EMAIL_VIA_RELAY", "1");
    const id = await makeUser(`${MARK}-c@example.test`);
    expect(await runMenuReminder("tiffin", "2099-01-05", "week:2099-01-05", [{ userId: id, name: "C" }])).toEqual({ queued: 1 });
    const rows = await db.select().from(relayOutbox).where(eq(relayOutbox.recipientId, id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ stream: "marketing", event: null, status: "pending" });
    // The engine's stored key for this run: cmp:<campaign>:<runKey>:<user>:email.
    const { publicId } = await ensureMenuReminder();
    expect(rows[0]!.idempotencyKey).toBe(`cmp:${publicId}:week:2099-01-05:${id}:email`);
    expect(rows[0]!.payload).toMatchObject({ event: MENU_REMINDER_KEY, vars: { weekLabel: expect.any(String), url: expect.any(String) } });
    expect((rows[0]!.payload as { vars: object }).vars).not.toHaveProperty("meals");
    expect(await rowsFor(id)).toHaveLength(0);
  });

  it("with EMAIL_VIA_RELAY on, does not queue a week the engine already reminded", async () => {
    await ensureMenuReminder();
    const id = await makeUser(`${MARK}-d@example.test`);
    await runSystemCampaign(deps, MENU_REMINDER_KEY, { runKey: "week:2099-01-19", recipients: [{ userId: id }] });
    vi.stubEnv("EMAIL_VIA_RELAY", "1");
    expect(await runMenuReminder("tiffin", "2099-01-19", "week:2099-01-19", [{ userId: id, name: "D" }])).toEqual({ queued: 0 });
    expect(await db.select().from(relayOutbox).where(eq(relayOutbox.recipientId, id))).toHaveLength(0);
  });

  it("a Health reminder campaign and its relay rows carry the healthgrab brand; the Indian one stays unbranded", async () => {
    const health = await ensureMenuReminder("healthy");
    const indian = await ensureMenuReminder();
    const brandOf = async (id: bigint) => (await db.select({ brand: (campaign as unknown as { brand: AnyPgColumn }).brand }).from(campaign).where(eq(campaign.id, id)))[0]!.brand;
    expect(await brandOf(health.id)).toBe("healthgrab");
    expect(await brandOf(indian.id)).toBeNull();
    vi.stubEnv("EMAIL_VIA_RELAY", "1");
    const id = await makeUser(`${MARK}-e@example.test`);
    await runMenuReminder("healthy", "2099-02-02", "week:2099-02-02", [{ userId: id, name: "E" }]);
    const [row] = await db.select().from(relayOutbox).where(eq(relayOutbox.recipientId, id));
    expect(row!.payload).toMatchObject({ vars: { brand: "healthgrab", meals: true } });
  });

  it("seeds meal wording for a category that orders meals, the usual wording otherwise", async () => {
    // Seeding never overwrites, so start from nothing.
    for (const c of [await ensureMenuReminder("healthy"), await ensureMenuReminder()]) {
      await db.delete(campaignContent).where(eq(campaignContent.campaignId, c.id));
      await db.delete(campaign).where(eq(campaign.id, c.id));
    }
    const contentOf = async (id: bigint) => (await db.select().from(campaignContent).where(eq(campaignContent.campaignId, id)))[0]!;
    expect((await contentOf((await ensureMenuReminder("healthy")).id)).subject).toBe("This week's menu is out — choose your meals");
    expect(await contentOf((await ensureMenuReminder()).id)).toMatchObject(await renderMenuReminder());
  });

  it("renders the meal copy on the relay path only when the row says meals", async () => {
    const subject = async (vars: Record<string, unknown>) => {
      const out = await renderRelayEmail({ event: MENU_REMINDER_KEY, locale: "en", vars: { weekLabel: "x", url: "u", ...vars }, stream: "transactional" }, null);
      return typeof out === "string" ? out : out.subject;
    };
    expect(await subject({ meals: true })).toBe("This week's menu is out — choose your meals");
    expect(await subject({})).toBe("This week's menu is out — pick your meals");
  });
});
