import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { buildHandlers, resolveRecipientAddress, type OutboxRow } from "../handlers.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

let seq = 0;
let phoneSeq = 0;
const tag = () => `${Date.now().toString(36)}_${(seq += 1)}`;
const seedUser = async (k: string, over: Partial<typeof s.users.$inferInsert> = {}) =>
  (await h.db
    .insert(s.users)
    .values({
      email: `h_${k}@example.com`,
      phone: `+1403${String(2000000 + (phoneSeq += 1)).slice(-7)}`,
      locale: "fr",
      bauthCreatedAt: new Date(),
      bauthUpdatedAt: new Date(),
      ...over,
    } as never)
    .returning())[0]!;

const makeOutboxRow = (over: Partial<OutboxRow>): OutboxRow => ({
  publicId: "nob_test",
  id: "nob_test",
  createdAt: 1,
  updatedAt: 1,
  createdBy: null,
  updatedBy: null,
  recipientId: null,
  recipientEmail: null,
  recipientPhone: null,
  channel: "email",
  kind: "transactional",
  event: null,
  campaignId: null,
  payload: {},
  status: "processing",
  attempts: 1,
  nextAttemptAt: 1,
  lastError: null,
  providerMessageId: null,
  deliveredAt: null,
  openedAt: null,
  clickedAt: null,
  bouncedAt: null,
  complainedAt: null,
  delayedAt: null,
  rejectedAt: null,
  renderFailedAt: null,
  dedupeKey: null,
  ...over,
});

describe("handlers on D1", () => {
  it("resolves recipient address with literal winning over user row", async () => {
    const load = vi.fn(async () => ({ email: "user@example.com", phone: "+14030000000", locale: "fr" }));
    expect(await resolveRecipientAddress({ recipientId: "usr_1", recipientEmail: "lit@example.com", recipientPhone: null }, "email", load)).toEqual({
      address: "lit@example.com",
      locale: "en",
    });
    expect(load).not.toHaveBeenCalled();
    expect(await resolveRecipientAddress({ recipientId: "usr_1", recipientEmail: null, recipientPhone: null }, "sms", load)).toEqual({
      address: "+14030000000",
      locale: "fr",
    });
    expect(await resolveRecipientAddress({ recipientId: null, recipientEmail: null, recipientPhone: null }, "email", load)).toBeNull();
  });

  it("delivers in_app feed rows, broadcasts, and skips missing recipientId", async () => {
    const k = tag();
    const u = await seedUser(k, { locale: "en" });
    await h.db.insert(s.notificationTemplate).values({
      event: "ticket_created",
      channel: "in_app",
      locale: "en",
      subject: "Ticket {{ticket.code}}",
      body: "Subject: {{ticket.subject}}",
      enabled: true,
    } as never);

    const broadcast = vi.fn(async () => {});
    const handlers = buildHandlers(h.db, { providers: {}, broadcast });

    expect(await handlers.in_app!(makeOutboxRow({ channel: "in_app", recipientId: null }))).toBeNull();

    const res = await handlers.in_app!(
      makeOutboxRow({
        channel: "in_app",
        recipientId: u.id,
        event: "ticket_created",
        payload: { href: "/me/support", vars: { ticket: { code: "T-9", subject: "Help" } } },
      }),
    );
    expect(res?.providerMessageId).toMatch(/^ntf_/);
    expect(broadcast).toHaveBeenCalledWith(expect.objectContaining({ userId: u.id, title: "Ticket T-9", body: "Subject: Help" }));
    const feed = await h.db.select().from(s.notifications).where(eq(s.notifications.userId, u.id));
    expect(feed).toHaveLength(1);
  });

  it("renders event emails (HTML-escaped vars, locale fallback, tracked routing) and marketing footer", async () => {
    const k = tag();
    const u = await seedUser(k, { locale: "fr" });
    await h.db.insert(s.notificationTemplate).values([
      {
        event: "order_activated",
        channel: "email",
        locale: "en",
        subject: "Hi {{order.customerName}}",
        html: "<p>Hi {{order.customerName}}</p>",
        text: "Hi {{order.customerName}}",
        enabled: true,
      },
      {
        event: "review_nudge",
        channel: "email",
        locale: "en",
        subject: "Review",
        html: "<p>Leave a review</p>",
        text: "Leave a review",
        enabled: true,
      },
    ] as never);

    const defaultSend = vi.fn(async () => ({ providerMessageId: "ses_default" }));
    const trackedSend = vi.fn(async () => ({ providerMessageId: "ses_tracked" }));
    const handlers = buildHandlers(h.db, {
      providers: { email: { send: defaultSend } },
      emailProviderFor: async (ev) => (ev === "order_activated" ? { send: trackedSend } : undefined),
      broadcast: async () => {},
      campaigns: {
        unsubscribe: { baseUrl: "https://app.example.com", secret: "sec" },
        sender: { name: "TiffinGrab", postalAddress: "1 Main St", email: "news@example.com" },
      },
    });

    // Falls back from fr to en and HTML-escapes vars.
    const r1 = await handlers.email!(
      makeOutboxRow({
        recipientId: u.id,
        event: "order_activated",
        payload: { vars: { order: { customerName: "<b>Bob</b>" } } },
      }),
    );
    expect(r1).toEqual({ providerMessageId: "ses_tracked" });
    expect(trackedSend).toHaveBeenCalledWith(
      expect.objectContaining({
        to: { email: u.email },
        subject: "Hi <b>Bob</b>",
        html: "<p>Hi &lt;b&gt;Bob&lt;/b&gt;</p>",
        text: "Hi <b>Bob</b>",
        stream: undefined,
      }),
    );

    // Event with kind="marketing" gets CASL footer, List-Unsubscribe headers, and marketing stream.
    await handlers.email!(
      makeOutboxRow({
        recipientId: u.id,
        kind: "marketing",
        event: "review_nudge",
        payload: {},
      }),
    );
    expect(defaultSend).toHaveBeenCalledWith(
      expect.objectContaining({
        stream: "marketing",
        from: { email: "news@example.com", name: "TiffinGrab" },
        headers: expect.objectContaining({ "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" }),
        html: expect.stringContaining("data-realm-unsub"),
      }),
    );

    // Unconfigured event returns null (skipped).
    expect(await handlers.email!(makeOutboxRow({ recipientEmail: u.email, event: "refund_issued", payload: {} }))).toBeNull();

    // Marketing event row with no campaigns config is skipped, never sent without a footer.
    const bareSend = vi.fn(async () => ({ providerMessageId: "ses_bare" }));
    const bare = buildHandlers(h.db, { providers: { email: { send: bareSend } }, broadcast: async () => {} });
    expect(await bare.email!(makeOutboxRow({ recipientId: u.id, kind: "marketing", event: "review_nudge", payload: {} }))).toBeNull();
    expect(bareSend).not.toHaveBeenCalled();
  });

  it("renders campaign email and sms, respects systemKey transactional stream, and skips without campaigns config", async () => {
    const k = tag();
    const [mktCamp] = await h.db.insert(s.campaign).values({ name: `Mkt ${k}`, channels: ["email", "sms"], audience: {}, brand: "gharka" } as never).returning();
    const [sysCamp] = await h.db
      .insert(s.campaign)
      .values({ name: `Sys ${k}`, channels: ["email"], audience: {}, systemKey: `menu_reminder_${k}` } as never)
      .returning();

    await h.db.insert(s.campaignContent).values([
      {
        campaignId: mktCamp!.id,
        channel: "email",
        locale: "en",
        subject: "Promo {{name}}",
        html: "<p>Promo {{name}}</p>",
        text: "Promo {{name}}",
      },
      {
        campaignId: mktCamp!.id,
        channel: "sms",
        locale: "en",
        subject: "SMS",
        body: "Text {{name}}",
        providerTemplateId: "tpl_sms_1",
      },
      {
        campaignId: sysCamp!.id,
        channel: "email",
        locale: "en",
        subject: "Weekly menu",
        html: "<p>Menu</p>",
        text: "Menu",
      },
    ] as never);

    // Without campaigns config, campaign rows are skipped rather than sent without unsubscribe footer.
    const noCampHandlers = buildHandlers(h.db, {
      providers: { email: { send: async () => ({ providerMessageId: "x" }) } },
      broadcast: async () => {},
    });
    expect(await noCampHandlers.email!(makeOutboxRow({ campaignId: mktCamp!.id, recipientEmail: "a@example.com" }))).toBeNull();

    const emailSend = vi.fn(async () => ({ providerMessageId: "ses_camp" }));
    const smsSend = vi.fn(async () => ({ providerMessageId: "tw_1" }));
    const handlers = buildHandlers(h.db, {
      providers: { email: { send: emailSend }, sms: { send: smsSend } },
      broadcast: async () => {},
      senderFor: (target) =>
        target.kind === "campaign" && target.campaign.brand === "gharka"
          ? { email: "gharka@example.com", name: "Gharka" }
          : undefined,
      campaigns: {
        unsubscribe: { baseUrl: "https://app.example.com", secret: "sec" },
        sender: { name: "TiffinGrab", postalAddress: "1 Main St", email: "news@example.com" },
      },
    });

    await handlers.email!(
      makeOutboxRow({ campaignId: mktCamp!.id, kind: "marketing", recipientEmail: "a@example.com", payload: { vars: { name: "Asha" } } }),
    );
    expect(emailSend).toHaveBeenLastCalledWith(
      expect.objectContaining({
        from: { email: "gharka@example.com", name: "Gharka" },
        tags: { campaign: mktCamp!.id },
        stream: "marketing",
        html: expect.stringContaining("Gharka"),
      }),
    );

    // System campaign keeps footer but leaves from transactional stream (stream: undefined, default from).
    await handlers.email!(makeOutboxRow({ campaignId: sysCamp!.id, kind: "marketing", recipientEmail: "a@example.com", payload: {} }));
    expect(emailSend).toHaveBeenLastCalledWith(
      expect.objectContaining({
        from: undefined,
        stream: undefined,
        html: expect.stringContaining("data-realm-unsub"),
      }),
    );

    await handlers.sms!(
      makeOutboxRow({ channel: "sms", campaignId: mktCamp!.id, recipientPhone: "+14035550101", payload: { vars: { name: "Asha" } } }),
    );
    expect(smsSend).toHaveBeenCalledWith({
      to: { phone: "+14035550101" },
      text: "Text Asha",
      providerTemplateId: "tpl_sms_1",
      vars: { name: "Asha" },
    });
  });
});
