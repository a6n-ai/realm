import type { ReactElement } from "react";
import { describe, expect, it } from "vitest";
import { render } from "react-email";
import { Layout, TEMPLATES } from "../transactional";
import { EVENT_ENTITY, availableVariables } from "@/lib/notifications/event-entities";

describe("transactional email templates", () => {
  it("covers each event once", () => {
    const events = TEMPLATES.map((t) => t.event);
    expect(new Set(events).size).toBe(events.length);
  });

  it.each(TEMPLATES.map((t) => [t.event, t] as const))("%s renders the shared footer and keeps placeholders", async (event, t) => {
    const html = await render(t.element);
    const text = await render(t.element, { plainText: true });
    expect(html).toContain("Email preferences");
    expect(html).toContain("https://app.tiffingrab.ca/me/account?section=notifications");
    expect(html).not.toMatch(/localhost|127\.0\.0\.1/);
    expect(text).toContain("TiffinGrab");
    // Registry-backed events must only use variables the editor knows about.
    if (EVENT_ENTITY[event as keyof typeof EVENT_ENTITY]) {
      const known = new Set(availableVariables(event as never));
      for (const m of `${t.subject}${html}`.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)) expect(known).toContain(m[1]);
    }
  });

  it.each([
    ["order_complimentary", "Hi {{order.customerName}}, we added a free tiffin to your plan."],
    ["holiday_declared", "Hi {{order.customerName}}, our kitchen is closed on {{order.date}}."],
    ["holiday_removed", "Hi {{order.customerName}}, we told you our kitchen would be closed on {{order.date}} for {{order.holidayName}}."],
    ["order_renewal_reminder", "Hi {{order.customerName}}, your {{order.mealSize}} plan ends {{order.lastTiffinWhen}}."],
    ["cutoff_changed", "Hi {{cutoff.customerName}}, here is when changes close for your deliveries."],
    ["order_receipt", "Hi {{order.customerName}}, your receipt for order {{order.code}} ({{order.mealSize}}) is attached as a PDF."],
  ])("%s keeps its greeting line", async (event, line) => {
    const t = TEMPLATES.find((x) => x.event === event)!;
    expect((await render(t.element, { plainText: true })).replace(/\s+/g, " ")).toContain(line);
  });

  it("the meal renewal reminder has no tiffin wording and links with the mode", async () => {
    const t = TEMPLATES.find((x) => x.event === "order_renewal_reminder_meals")!;
    const html = await render(t.element);
    const text = await render(t.element, { plainText: true });
    expect(t.subject).toBe("Your last meals arrive {{order.lastTiffinWhen}}");
    // The wordmark and tagline are swapped at send time, so body text must not say tiffin.
    const own = `${t.subject} ${text}`.replace(/\{\{order\.lastTiffin(When)?\}\}/g, "").replace(/tiffin\s*grab/gi, "").replace(/Home-style tiffins[^.]*\./g, "");
    expect(own).not.toMatch(/tiffin/i);
    expect(html).toContain("/me/renew?mode={{order.mode}}");
    expect(text.replace(/\s+/g, " ")).toContain("Hi {{order.customerName}}, your {{order.mealSize}} plan ends {{order.lastTiffinWhen}}.");
  });
  it("order_receipt keeps its subject", () => {
    expect(TEMPLATES.find((x) => x.event === "order_receipt")!.subject).toBe("Your TiffinGrab receipt for order {{order.code}}");
  });

  it("whatsapp_link_code shows the code in the body only and warns against sharing it", async () => {
    const t = TEMPLATES.find((x) => x.event === "whatsapp_link_code")!;
    const text = (await render(t.element, { plainText: true })).replace(/\s+/g, " ");
    expect(t.subject).toBe("Your code to connect WhatsApp to TiffinGrab");
    expect((t.element as ReactElement<{ preview: string }>).props.preview).not.toContain("{{otp}}");
    // Once, so not in the preview or anywhere else an inbox list would show it.
    expect((await render(t.element)).split("{{otp}}")).toHaveLength(2);
    expect(text).toContain("{{otp}}");
    expect(text).toContain("Only type this code in your own WhatsApp chat with TiffinGrab. Never share it. Didn't ask for it? Ignore this email.");
    expect(await render(t.element)).not.toContain("magic-link");
  });

  it("renders HealthGrab name and green accent for the healthgrab brand", async () => {
    const html = await render(<Layout preview="p" brand="healthgrab">hi</Layout>);
    expect(html).toContain("Health");
    expect(html).toContain("#2F8F4E");
    expect((await render(<Layout preview="p" brand="healthgrab">hi</Layout>, { plainText: true }))).toContain("HealthGrab");
    expect(html).not.toContain("home-style");
  });
});
