import { describe, expect, test } from "vitest";
import type { Details } from "../../organization/schemas";
import type { NotifyEvent } from "../outbox";
import { DEFAULT_TEMPLATES, detailRows, eventMail, EVENT_INFO, sampleValues, templateProblems, TEMPLATE_VARS } from "../templates";

const kitchen = { name: "Gharka", phone: "+971 4 000 0000", address: "Al Quoz", city: "Dubai" } as Details;
const to = { name: "Asha <b>", kitchen };
const EVENTS = Object.keys(EVENT_INFO) as NotifyEvent[];

describe("built-in emails", () => {
  test("an order mail reads as before: formatted money and day, customer text escaped", () => {
    const m = eventMail("order_created", { planName: "Full Meal", days: 6, startDate: "2026-12-09", total: 54000 }, to);
    expect(m.subject).toBe("Your Gharka order is booked");
    expect(m.text).toContain("Hi Asha <b>,\n\nPlan: Full Meal\nDays: 6\nStarts: Wed 9 Dec\nTotal: AED 540.00\n\nThank you for ordering with Gharka.");
    expect(m.html).toMatch(/<p [^>]*>Hi Asha &lt;b&gt;,<\/p>/);
    expect(m.text).toMatch(/Gharka\n\+971 4 000 0000\nAl Quoz, Dubai\n$/);
  });

  test("a refund says where the money went", () => {
    expect(eventMail("refund_issued", { amount: 500, toWallet: true }, to).text).toContain("We put AED 5.00 back into your wallet.");
    expect(eventMail("refund_issued", { amount: 500, toWallet: false }, to).text).toContain("It can take a few days to reach you.");
  });

  test("a cancelled order that never had deliveries says so", () => {
    expect(eventMail("order_cancelled", { planName: "Full Meal", waiting: true }, to).text).toContain("No deliveries were booked.");
    expect(eventMail("order_cancelled", { planName: "Full Meal" }, to).text).toContain("still delivered.");
  });

  test("a ticket mail tells the customer how to answer", () => {
    expect(eventMail("ticket_created", { subject: "Late meal" }, to).text).toContain("To answer, call or message us on +971 4 000 0000.");
  });

  test("every event has a default whose variables the event offers, and a sample for each", () => {
    for (const e of EVENTS) {
      const d = DEFAULT_TEMPLATES[e];
      expect(templateProblems(e, d)).toEqual([]);
      const keys = TEMPLATE_VARS[e].map((v) => v.key);
      expect(Object.keys(sampleValues(e)).sort()).toEqual([...keys].sort());
    }
  });
});

describe("a kitchen's own wording", () => {
  const own = { subject: "{{name}}, thanks for {{amount}}", body: "Got {{amount}} on {{planName}}.\n\nSee you soon" };

  test("it replaces the built-in text and keeps the greeting and footer", () => {
    const m = eventMail("payment_received", { amount: 10000, planName: "Full Meal" }, to, own);
    expect(m.subject).toBe("Asha <b>, thanks for AED 100.00");
    expect(m.text).toBe("Hi Asha <b>,\n\nAmount: AED 100.00\nPlan: Full Meal\n\nGot AED 100.00 on Full Meal.\n\nSee you soon\n\nGharka\n+971 4 000 0000\nAl Quoz, Dubai\n");
    expect(m.html).toMatch(/>Got AED 100\.00 on Full Meal\.<\/p><p [^>]*>See you soon<\/p>/);
  });

  test("a variable the event does not have is reported, with its name, on save", () => {
    expect(templateProblems("wallet_credited", { subject: "Hi {{name}}", body: "{{amount}} and {{planName}} and {{nope}}" })).toEqual(["planName", "nope"]);
  });

  test("an empty subject or body is a problem too", () => {
    expect(templateProblems("wallet_credited", { subject: " ", body: "x" })).toEqual(["subject"]);
    expect(templateProblems("wallet_credited", { subject: "x", body: "  " })).toEqual(["body"]);
  });

  test("a variable that vanished after the template was saved renders as nothing, not as braces", () => {
    const m = eventMail("wallet_credited", { amount: 100 }, to, { subject: "x {{gone}}", body: "y {{gone}}z" });
    expect(m.subject).toBe("x");
    expect(m.text).toContain("y z");
  });
});

describe("the summary card", () => {
  const base = { subject: "s", body: "b" };

  test("a kitchen's own rows replace the built-in card, in their order", () => {
    const m = eventMail("order_created", { planName: "Full Meal", days: 6, startDate: "2026-12-09", total: 54000 }, to, { ...base, details: "Total due: {{total}}\nMeals: {{planName}}" });
    expect(m.text).toContain("Total due: AED 540.00\nMeals: Full Meal");
    expect(m.html).toContain(">Total due</td>");
  });

  test("an empty card shows no card", () => {
    const m = eventMail("order_created", { planName: "Full Meal", days: 6, startDate: "2026-12-09", total: 54000 }, to, { ...base, details: "" });
    expect(m.text).toBe("Hi Asha <b>,\n\nb\n\nGharka\n+971 4 000 0000\nAl Quoz, Dubai\n");
    expect(m.html).not.toContain("white-space:nowrap");
  });

  test("lines without a label, and rows that fill to nothing, are left out", () => {
    expect(detailRows("Plan: {{planName}}\nno label here\nGone: {{gone}}\n: {{planName}}", { planName: "Full Meal" })).toEqual([["Plan", "Full Meal"]]);
  });

  test("a variable the event does not have is reported from the card too", () => {
    expect(templateProblems("wallet_credited", { ...base, details: "Plan: {{planName}}" })).toEqual(["planName"]);
  });
});
describe("account and completion emails", () => {
  const empty = {} as Details;
  const who = { name: "there", kitchen: empty };
  test("the code box is added even when the template has no {{code}}", () => {
    const m = eventMail("sign_in_code", { code: "482910" }, who, { subject: "Hello", body: "Welcome back." }, { code: "482910" });
    expect(m.html).toContain("482910");
    expect(m.subject).toBe("Hello");
  });
  test("the default sign-in subject carries the code", () => {
    expect(eventMail("sign_in_code", { code: "482910" }, who, undefined, { code: "482910" }).subject).toBe("Your Ghar Ka sign-in code: 482910");
  });
  test("the reset code mail says reset-password code", () => {
    expect(eventMail("password_reset_code", { code: "111222" }, who, undefined, { code: "111222" }).subject).toBe("Your Ghar Ka reset-password code: 111222");
  });
  test("the invite has a button with the link, in html and text", () => {
    const link = "https://app.example.com/invite?token=abc";
    const m = eventMail("staff_invite", { inviterName: "Asha" }, who, undefined, { link: { href: link, label: "Accept invitation" } });
    expect(m.subject).toBe("Asha invited you to Ghar Ka");
    expect(m.html).toContain(`href="${link}"`);
    expect(m.text).toContain(link);
  });
  test("order_completed fills plan and last delivery", () => {
    const m = eventMail("order_completed", { planName: "Full Meal", endDate: "2026-12-15" }, to);
    expect(m.text).toContain("Full Meal");
    expect(m.text).toContain("Tue 15 Dec");
  });
  test("the new events are grouped: six under Account, order_completed under Orders", () => {
    const account = EVENTS.filter((e) => EVENT_INFO[e].category === "Account").sort();
    expect(account).toEqual(["email_verification_code", "password_changed", "password_reset_code", "sign_in_code", "staff_invite", "welcome"]);
    expect(EVENT_INFO.order_completed.category).toBe("Orders");
  });
});
