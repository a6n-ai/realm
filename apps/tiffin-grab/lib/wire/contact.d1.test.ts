import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";

vi.mock("@/lib/auth/session.d1", () => ({ getSession: async () => null }));
const tracked = vi.hoisted(() => ({ calls: 0 }));
vi.mock("@/lib/services/tracking.d1", () => ({ trackConversion: () => { tracked.calls++; } }));
vi.mock("@/lib/web/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "203.0.113.9" }) }));

import { createWebsiteInquiry } from "./contact.d1";

let h: Awaited<ReturnType<typeof openD1>>;
let n = 0;
const email = () => `web-${n++}@test.invalid`;

beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
  await h.db.insert(s.leadSources).values([{ key: "website", label: "Website" }] as never);
  await h.db.insert(s.users).values([{ name: "System", email: "system@tiffingrab.internal", role: "admin", isSystem: true, bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() }] as never);
});
afterAll(() => h.close?.());

describe("contact form on D1", () => {
  it("files a website lead, fires one Lead event and folds a repeat into the same lead", async () => {
    const e = email();
    const first = await createWebsiteInquiry({ fullName: "Web Lead", phone: "+16475559100", email: e, message: "Interested" });
    expect(first).toMatchObject({ ok: true });
    const [row] = await h.db.select().from(s.inquiries).where(eq(s.inquiries.phone, "+16475559100"));
    expect(row?.notes).toBe("Interested");
    expect(tracked.calls).toBe(1);
    await createWebsiteInquiry({ fullName: "Web Lead", phone: "+16475559100", email: e });
    expect(await h.db.select().from(s.inquiries).where(eq(s.inquiries.phone, "+16475559100"))).toHaveLength(1);
    expect(tracked.calls).toBe(1);
  });

  it("accepts a honeypot silently and writes nothing", async () => {
    const res = await createWebsiteInquiry({ fullName: "Bot", phone: "+16475559101", email: email(), company: "Acme" });
    expect(res).toEqual({ ok: true, waitlisted: false });
    expect(await h.db.select().from(s.inquiries).where(eq(s.inquiries.phone, "+16475559101"))).toHaveLength(0);
  });

  it("rejects a bad phone with a validation error", async () => {
    await expect(createWebsiteInquiry({ fullName: "X", phone: "123", email: email() })).rejects.toThrow(/phone/i);
  });

  it("refuses the 21st attempt from one address within the hour", async () => {
    const out: unknown[] = [];
    for (let i = 0; i < 22; i++) out.push(await createWebsiteInquiry({ fullName: "Spam", phone: "+16475559102", email: email() }));
    expect(out.filter((r) => (r as { error?: string }).error)).not.toHaveLength(0);
  });
});
