import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import {
  appendUnsubscribeFooter,
  loadCampaignContent,
  renderCampaignEmail,
  renderCampaignText,
  renderEmailForEvent,
  renderInAppForEvent,
  withPreviewFooter,
} from "../template.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

let seq = 0;
const tag = () => `${Date.now().toString(36)}_${(seq += 1)}`;

describe("template on D1", () => {
  it("renders event email and in_app templates with locale fallback, HTML escaping, and enabled guard", async () => {
    await h.db.insert(s.notificationTemplate).values([
      {
        event: "order_created",
        channel: "email",
        locale: "en",
        subject: "Order {{code}} for {{name}}",
        html: "<p>Hello {{name}}</p>",
        text: "Hello {{name}}",
        enabled: true,
      },
      {
        event: "order_created",
        channel: "email",
        locale: "fr",
        subject: "Disabled FR",
        html: "<p>Disabled</p>",
        text: "Disabled",
        enabled: false,
      },
      {
        event: "order_created",
        channel: "in_app",
        locale: "en",
        subject: "New order {{code}}",
        body: "For {{name}}",
        enabled: true,
      },
    ] as never);

    // fr row is disabled, so it falls back to en and HTML-escapes vars only in HTML.
    const email = await renderEmailForEvent(h.db, "order_created", "fr", { code: "D-1", name: "<b>Alice</b>" });
    expect(email).toEqual({
      subject: "Order D-1 for <b>Alice</b>",
      html: "<p>Hello &lt;b&gt;Alice&lt;/b&gt;</p>",
      text: "Hello <b>Alice</b>",
    });

    const inApp = await renderInAppForEvent(h.db, "order_created", "en", { code: "D-1", name: "Alice" });
    expect(inApp).toEqual({ title: "New order D-1", body: "For Alice" });

    expect(await renderEmailForEvent(h.db, "refund_issued", "en", {})).toBeNull();
  });

  it("loads and renders campaign email (with attachments & custom loader) and text channels", async () => {
    const k = tag();
    const [camp] = await h.db
      .insert(s.campaign)
      .values({ name: `Tpl ${k}`, channels: ["email", "sms"], audience: {} } as never)
      .returning();

    const attachments = [{ filename: "menu.pdf", url: "https://example.com/menu.pdf", contentType: "application/pdf" }];
    await h.db.insert(s.campaignContent).values([
      {
        campaignId: camp!.id,
        channel: "email",
        locale: "en",
        subject: "Hi {{contact.first_name}}",
        html: "<body><p>Hi {{contact.first_name}}</p></body>",
        text: "Hi {{contact.first_name}}",
        attachments,
      },
      {
        campaignId: camp!.id,
        channel: "sms",
        locale: "en",
        subject: "SMS",
        body: "Hey {{contact.first_name}}",
        providerTemplateId: "tw_tpl_9",
      },
    ] as never);

    const rows = await loadCampaignContent(h.db, camp!.id);
    expect(rows).toHaveLength(2);

    const spyLoader = vi.fn(loadCampaignContent);
    const renderedEmail = await renderCampaignEmail(
      h.db,
      camp!.id,
      "fr",
      { contact: { first_name: "<Bob>" } },
      spyLoader,
    );
    expect(spyLoader).toHaveBeenCalledTimes(1);
    expect(renderedEmail).toEqual({
      subject: "Hi <Bob>",
      html: "<body><p>Hi &lt;Bob&gt;</p></body>",
      text: "Hi <Bob>",
      attachments,
    });

    const withFooter = appendUnsubscribeFooter(renderedEmail!, {
      url: "https://app.example.com/unsubscribe?t=1",
      sender: "TiffinGrab",
      address: "1 Main St",
    });
    expect(withFooter.html).toContain("data-realm-unsub");
    expect(withPreviewFooter([{ channel: "email", html: "<p>Hi</p>", text: "Hi" }], {
      url: "https://app.example.com/unsub",
      sender: "TiffinGrab",
      address: "1 Main St",
    })[0]!.previewHtml).toContain("Added automatically at send");

    const sms = await renderCampaignText(h.db, camp!.id, "sms", "en", { contact: { first_name: "Bob" } });
    expect(sms).toEqual({ title: "SMS", body: "Hey Bob", providerTemplateId: "tw_tpl_9" });
    expect(await renderCampaignText(h.db, camp!.id, "whatsapp", "en", {})).toBeNull();
  });
});
