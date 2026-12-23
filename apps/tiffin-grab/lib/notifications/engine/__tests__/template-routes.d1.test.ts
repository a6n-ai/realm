import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { saveEmailTemplate, saveEmailTemplateSchema } from "../template-routes.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

describe("template-routes on D1", () => {
  it("saves a new template at revision 1, increments on matching revision, and rejects stale revisions with 409", async () => {
    const parsed = saveEmailTemplateSchema.parse({
      event: "payment_approved",
      locale: "en",
      subject: "Payment approved {{order.code}}",
      body: "<p>Approved for {{order.customerName}}</p>",
      html: "<p>Approved for {{order.customerName}}</p>",
      preheader: "Receipt inside",
      enabled: true,
      revision: 0,
    });

    const first = await saveEmailTemplate(h.db, parsed, ["order.code", "order.customerName"]);
    expect(first).toMatchObject({ revision: 1 });
    if ("error" in first) throw new Error(first.error);

    const second = await saveEmailTemplate(
      h.db,
      { ...parsed, subject: "Updated {{order.code}}", revision: first.revision },
      ["order.code", "order.customerName"],
    );
    expect(second).toMatchObject({ revision: 2 });

    // Stale revision guard: tab holding revision 1 gets 409 without overwriting revision 2.
    const stale = await saveEmailTemplate(
      h.db,
      { ...parsed, subject: "Stale overwrite", revision: 1 },
      ["order.code", "order.customerName"],
    );
    expect(stale).toEqual({
      error: "This template was changed in another tab — reload to continue",
      status: 409,
    });

    const [row] = await h.db
      .select()
      .from(s.notificationTemplate)
      .where(
        and(
          eq(s.notificationTemplate.event, "payment_approved"),
          eq(s.notificationTemplate.channel, "email"),
          eq(s.notificationTemplate.locale, "en"),
        ),
      );
    expect(row).toMatchObject({ revision: 2, subject: "Updated {{order.code}}", enabled: true });
  });

  it("rejects unknown variables with 422 and isolates templates by (event, locale)", async () => {
    const bad = await saveEmailTemplate(
      h.db,
      {
        event: "ticket_created",
        locale: "en",
        subject: "Ticket {{ticket.code}}",
        body: "<p>{{ticket.secret}}</p>",
        html: "<p>{{ticket.secret}}</p>",
        preheader: "",
        enabled: true,
        revision: 0,
      },
      ["ticket.code"],
    );
    expect(bad).toMatchObject({ status: 422 });
    if (!("error" in bad)) throw new Error("expected 422");
    expect(bad.error).toContain("ticket.secret");

    const en = await saveEmailTemplate(
      h.db,
      {
        event: "ticket_created",
        locale: "en",
        subject: "Ticket {{ticket.code}}",
        body: "<p>Created</p>",
        html: "<p>Created</p>",
        preheader: "",
        enabled: true,
        revision: 0,
      },
      ["ticket.code"],
    );
    const fr = await saveEmailTemplate(
      h.db,
      {
        event: "ticket_created",
        locale: "fr",
        subject: "Billet {{ticket.code}}",
        body: "<p>Cree</p>",
        html: "<p>Cree</p>",
        preheader: "",
        enabled: true,
        revision: 0,
      },
      ["ticket.code"],
    );
    expect(en).toMatchObject({ revision: 1 });
    expect(fr).toMatchObject({ revision: 1 });
  });
});
