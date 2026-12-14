import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildUnsubscribeUrl } from "@relay/engine";
import { NotFoundError, ValidationError } from "@foundry/commons";
import * as schema from "@/db/d1/schema";
import { bindDbForTests } from "@/db/d1/client";
import { openD1 } from "@/db/d1/spike/harness";
import { datesFor, seedOrder } from "@/db/d1/spike/seed";
import { applyUnsubscribe } from "../apply-unsubscribe.d1";
import { activeCustomers, runMenuReminder, sendMenuReminderForWeek, sendMenuReminderToCustomer, sendMenuRemindersToCustomer } from "../menu-reminder.d1";
import { renewalCandidates, sendRenewalReminderNow, sendRenewalReminders } from "../renewal-reminder.d1";
import { reviewNudgeEmailProviderD1 } from "../review-nudge-provider.d1";
import { suppressEmailRecipient } from "../suppression.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h?.close(); });

const n = async (q: string) => (await h.d1.prepare(q).first<{ n: number }>())!.n;
const NOW = Date.UTC(2026, 11, 18, 15);

/** An active customer whose plan ends on 2026-12-23 (3 daily tiffins from the 21st). */
async function ending(trial = false) {
  const s = await seedOrder(h.db, "active");
  await h.d1.exec(`update users set status = 'active', name = 'Asha Rao', email = 'asha-${s.user.id}@x.com' where id = '${s.user.id}'`);
  if (trial) await h.d1.exec(`update orders set trial_length = 3 where id = '${s.order.id}'`);
  await h.db.insert(schema.deliveries).values(datesFor(s.order, 3) as never);
  return s;
}
// substr, not LIKE: D1 refuses a LIKE pattern over 50 bytes.
const mail = (prefix: string) => n(`select count(*) n from relay_outbox where substr(idempotency_key, 1, ${prefix.length}) = '${prefix}'`);

describe("renewal reminders", () => {
  it("the daily job queues the 5-day reminder once per plan ending, however often it runs, and the bookkeeping hooks never stop it", async () => {
    const s = await ending();
    const logged: string[] = [];
    const fx = { timezone: "UTC", now: NOW, bookkeeping: { logReminderSent: async (_o: string, k: string) => { logged.push(k); throw new Error("inquiry down"); }, onError: () => {} } };
    const first = await sendRenewalReminders(h.db, fx);
    expect(first.days5).toBeGreaterThanOrEqual(1);
    const key = `renewal:${s.order.id}:2026-12-23:5`;
    expect(await mail(key)).toBe(1);
    expect(logged).toContain(key);
    await sendRenewalReminders(h.db, fx);
    expect(await mail(key)).toBe(1);
    const row = await h.d1.prepare(`select event, recipient_id r, stream from relay_outbox where substr(idempotency_key, 1, ${key.length}) = '${key}'`).first<{ event: string; r: string; stream: string }>();
    expect(row).toMatchObject({ event: "order_renewal_reminder", r: s.user.id, stream: "transactional" });
  });

  it("a customer with a later plan, a trial, or an inactive account gets none", async () => {
    const renewed = await ending();
    await h.db.insert(schema.orders).values({ ...renewed.order, id: undefined, deploymentId: `${renewed.order.deploymentId}-n`, startDate: "2026-12-30", createdAt: renewed.order.createdAt + 5 } as never);
    const trial = await ending(true);
    const gone = await ending();
    await h.d1.exec(`update users set status = 'suspended' where id = '${gone.user.id}'`);
    const ids = (await renewalCandidates(h.db, "all", "2026-12-23")).map((c) => c.orderId);
    expect(ids).not.toContain(renewed.order.id);
    expect(ids).not.toContain(trial.order.id);
    expect(ids).not.toContain(gone.order.id);
    expect(await renewalCandidates(h.db, [], "2026-12-23")).toEqual([]);
    expect((await renewalCandidates(h.db, [renewed.org.id], "2026-12-23"))).toEqual([]);
  });

  it("staff send now: scoped to their organizations, once a day, and only for a running plan with no next plan", async () => {
    const s = await ending(true);
    const other = (await seedOrder(h.db)).org.id;
    for (const visible of [[other], []]) await expect(sendRenewalReminderNow(h.db, { visible }, s.order.id, { timezone: "UTC", now: NOW })).rejects.toThrow(NotFoundError);
    expect(await sendRenewalReminderNow(h.db, { visible: [s.org.id] }, s.order.id, { timezone: "UTC", now: NOW })).toBe("sent");
    expect(await sendRenewalReminderNow(h.db, { visible: "all" }, s.order.id, { timezone: "UTC", now: NOW })).toBe("already-sent");
    expect(await mail(`renewal:${s.order.id}:2026-12-23:staff-2026-12-18`)).toBe(1);
    await expect(sendRenewalReminderNow(h.db, { visible: "all" }, s.order.id, { timezone: "UTC", now: Date.UTC(2027, 0, 5) })).rejects.toThrow(ValidationError);
  });
});

let weeks = 0;
describe("menu reminders", () => {
  async function week(orgId: string, category = "tiffin") {
    const start = `2027-01-${String(4 + 7 * weeks++).padStart(2, "0")}`;
    const [w] = await h.db.insert(schema.menuWeeks).values({ weekStart: start, foodCategory: category, status: "released", orderCutoff: NOW, organizationId: orgId } as never).returning();
    return w!;
  }

  it("queues one marketing reminder per active customer of the week's organization, once however often it is pressed", async () => {
    const s = await ending();
    const w = await week(s.org.id);
    const fx = { baseUrl: "https://app.example.com", now: NOW };
    expect((await activeCustomers(h.db, [s.org.id])).map((c) => c.userId)).toEqual([s.user.id]);
    expect(await sendMenuReminderForWeek(h.db, { visible: [s.org.id] }, w.id, fx)).toEqual({ queued: 1 });
    expect(await sendMenuReminderForWeek(h.db, { visible: [s.org.id] }, w.id, fx)).toEqual({ queued: 0 });
    const row = await h.d1.prepare(`select event, stream, payload from relay_outbox where recipient_id = '${s.user.id}' and substr(idempotency_key, 1, 37) = 'menu_reminder:tiffin:week:${w.weekStart}:'`).first<{ event: string | null; stream: string; payload: string }>();
    expect(row!.stream).toBe("marketing");
    expect(JSON.parse(row!.payload)).toMatchObject({ event: "menu_reminder", vars: { url: "https://app.example.com/me/deliveries" } });
  });

  it("another organization's staff cannot send a week or reach a customer", async () => {
    const s = await ending();
    const w = await week(s.org.id);
    const other = (await seedOrder(h.db)).org.id;
    const fx = { baseUrl: "https://app.example.com", now: NOW };
    for (const visible of [[other], []]) {
      await expect(sendMenuReminderForWeek(h.db, { visible }, w.id, fx)).rejects.toThrow(ValidationError);
      await expect(sendMenuReminderToCustomer(h.db, { visible }, s.user.id, "tiffin", fx)).rejects.toThrow(NotFoundError);
      await expect(sendMenuRemindersToCustomer(h.db, { visible }, s.user.id, fx)).rejects.toThrow(NotFoundError);
      expect(await activeCustomers(h.db, visible)).not.toContainEqual(expect.objectContaining({ userId: s.user.id }));
    }
    expect(await mail(`menu_reminder:tiffin:week:${w.weekStart}`)).toBe(0);
  });

  it("one customer: each press sends (a new run key), one per food category they run", async () => {
    const s = await ending();
    await week(s.org.id);
    const a = { visible: [s.org.id] };
    expect(await sendMenuReminderToCustomer(h.db, a, s.user.id, "tiffin", { baseUrl: "https://x.test", now: 1000 })).toEqual({ queued: 1 });
    expect(await sendMenuReminderToCustomer(h.db, a, s.user.id, "tiffin", { baseUrl: "https://x.test", now: 2000 })).toEqual({ queued: 1 });
    expect(await sendMenuRemindersToCustomer(h.db, a, s.user.id, { baseUrl: "https://x.test", now: 3000 })).toEqual({ queued: 1 });
    expect(await mail("menu_reminder:tiffin:manual:")).toBeGreaterThanOrEqual(3);
    expect(await runMenuReminder(h.db, { foodCategory: "tiffin", weekStart: "2026-12-21", runKey: "x", recipients: [] }, { baseUrl: "https://x.test" })).toEqual({ queued: 0 });
  });
});

describe("suppression, unsubscribe and the review nudge", () => {
  const rows = (email: string) => n(`select count(*) n from relay_block_queue where email = '${email}'`);

  it("a bounce is queued for Relay once; a complaint on the same address is its own row", async () => {
    await suppressEmailRecipient(h.db, " Bounce@X.com ", "bounce:Permanent");
    await suppressEmailRecipient(h.db, "bounce@x.com", "bounce:Permanent");
    expect(await rows("bounce@x.com")).toBe(1);
    await suppressEmailRecipient(h.db, "bounce@x.com", "complaint");
    expect(await rows("bounce@x.com")).toBe(2);
    const r = await h.d1.prepare(`select stream, source from relay_block_queue where email = 'bounce@x.com' limit 1`).first<{ stream: string | null; source: string }>();
    expect(r).toEqual({ stream: null, source: "ses" });
  });

  const SECRET = "test-unsubscribe-secret-0123456789abcdef";
  const link = (address: string, token?: string) => {
    const built = new URL(buildUnsubscribeUrl("https://app.tiffingrab.ca", SECRET, address));
    if (token !== undefined) built.searchParams.set("token", token);
    return built;
  };

  it("a valid link queues a marketing opt-out once; a bad token, no secret or a non-email queues nothing", async () => {
    const audited: unknown[] = [];
    const fx = { secret: SECRET, campaignFor: async () => ({ ref: "cmp_1", name: "Winter" }), audit: async (e: unknown) => void audited.push(e) };
    expect(await applyUnsubscribe(h.db, link("Ana@X.ca"), "link", fx)).toEqual({ applied: true, address: "ana@x.ca" });
    await applyUnsubscribe(h.db, link("Ana@X.ca"), "one-click", fx);
    expect(await rows("ana@x.ca")).toBe(1);
    const queued = await h.d1.prepare(`select reason, stream, source from relay_block_queue where email = 'ana@x.ca'`).first();
    expect(queued).toEqual({ reason: "unsubscribe", stream: "marketing", source: "link" });
    expect(await applyUnsubscribe(h.db, link("bad@x.ca", "00"), "link", fx)).toEqual({ applied: false, address: null });
    expect(await applyUnsubscribe(h.db, link("nosecret@x.ca"), "link", { secret: null })).toEqual({ applied: false, address: null });
    expect((await applyUnsubscribe(h.db, link("+16475551212"), "link", fx)).applied).toBe(false);
    expect(await rows("bad@x.ca") + (await rows("nosecret@x.ca"))).toBe(0);
    expect(audited).toEqual(Array(2).fill({ entity: "email_block", entityPublicId: "ana@x.ca", operation: "create", changes: { by: "customer" } }));
    const url = link("camp@x.ca");
    url.searchParams.set("campaignId", "42");
    await applyUnsubscribe(h.db, url, "link", fx);
    expect(await h.d1.prepare(`select campaign_ref r, campaign_name nm from relay_block_queue where email = 'camp@x.ca'`).first()).toEqual({ r: "cmp_1", nm: "Winter" });
  });

  it("the review nudge provider queues the rendered email to Relay", async () => {
    const out = await reviewNudgeEmailProviderD1(h.db, { now: NOW }).send({ to: { email: "fan@x.com" }, subject: "How was it?", html: "<p>hi</p>", text: "hi" } as never);
    expect(out).toEqual({ providerMessageId: "queued", provider: "review-nudge-outbox" });
    const row = await h.d1.prepare(`select event, stream, payload from relay_outbox where recipient_email = 'fan@x.com'`).first<{ event: string | null; stream: string; payload: string }>();
    expect(row!.stream).toBe("transactional");
    expect(JSON.parse(row!.payload)).toMatchObject({ event: "review_nudge", vars: { subject: "How was it?", html: "<p>hi</p>" } });
  });
});
