import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";

let current: unknown = null;
vi.mock("@/lib/auth/session.d1", () => ({ getSession: async () => current }));

import { inquiriesService } from "./inquiries.d1";

let h: Awaited<ReturnType<typeof openD1>>;
let orgId: string;
let otherOrgId: string;
let admin: { id: string };
let colleague: { id: string };
let n = 0;
const phone = () => `+1647555${String(3000 + n++)}`;
const sessionFor = (userId: string, org: string) => ({ user: { id: userId, role: "admin", platformRole: null }, session: { activeOrganizationId: org } });

beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
  await h.db.insert(s.leadSources).values([{ key: "website", label: "Website" }] as never);
  [{ id: orgId }, { id: otherOrgId }] = (await h.db.insert(s.organization).values([{ name: "Main", clientCode: "TG" }, { name: "Other", clientCode: "OT" }] as never).returning()) as { id: string }[];
  [admin, colleague] = (await h.db.insert(s.users).values([
    { email: "a@x.com", role: "admin", name: "Staff A", bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() },
    { email: "b@x.com", role: "admin", name: "Staff B", bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() },
  ] as never).returning()) as unknown as [{ id: string }, { id: string }];
  await h.db.insert(s.member).values([{ organizationId: orgId, userId: admin.id, role: "admin" }, { organizationId: orgId, userId: colleague.id, role: "admin" }] as never);
});
afterAll(async () => { bindDbForTests(null); await h.close(); });

describe("inquiriesService on D1", () => {
  it("takes a lead from a signed-out form, folds a repeat, and keeps it out of another client's staff", async () => {
    current = null;
    const p = phone();
    const first = await inquiriesService.createOrFold({ phone: p, fullName: "Asha", sourceKey: "website" });
    expect(first.outcome).toBe("created");
    const again = await inquiriesService.createOrFold({ phone: p, fullName: "Asha", sourceKey: "website" });
    expect(again.folded).toBe(true);

    await h.db.update(s.inquiries).set({ organizationId: orgId } as never).where(eq(s.inquiries.id, first.inquiry.id));
    current = sessionFor(admin.id, orgId);
    expect((await inquiriesService.read(first.inquiry.id)).id).toBe(first.inquiry.id);

    const stranger = (await h.db.insert(s.users).values({ email: "c@x.com", role: "admin", name: "C", bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never).returning())[0]!;
    await h.db.insert(s.member).values({ organizationId: otherOrgId, userId: stranger.id, role: "admin" } as never);
    current = sessionFor(stranger.id, otherOrgId);
    await expect(inquiriesService.read(first.inquiry.id)).rejects.toThrow();
  });

  it("lets staff add a note and change the stage, and refuses a signed-out caller", async () => {
    current = null;
    const { inquiry } = await inquiriesService.createOrFold({ phone: phone(), fullName: "Ravi", sourceKey: "website" });
    await h.db.update(s.inquiries).set({ organizationId: orgId } as never).where(eq(s.inquiries.id, inquiry.id));
    await expect(inquiriesService.addNote(inquiry.id, "hi")).rejects.toThrow(/Sign in/);

    current = sessionFor(admin.id, orgId);
    await inquiriesService.addNote(inquiry.id, "called, no answer");
    const acts = await h.db.select().from(s.inquiryActivities).where(eq(s.inquiryActivities.inquiryId, inquiry.id));
    expect(acts.some((a) => a.type === "note")).toBe(true);
    await inquiriesService.markLost(inquiry.id, "price" as never, "no thanks");
    expect((await inquiriesService.read(inquiry.id)).stage).toBe("lost");
  });

  it("reassigns to a colleague of the same client", async () => {
    current = null;
    const { inquiry } = await inquiriesService.createOrFold({ phone: phone(), fullName: "Mina", sourceKey: "website" });
    await h.db.update(s.inquiries).set({ organizationId: orgId } as never).where(eq(s.inquiries.id, inquiry.id));
    current = sessionFor(admin.id, orgId);
    await inquiriesService.reassign(inquiry.id, colleague.id);
    expect((await inquiriesService.read(inquiry.id)).currentOwner).toBe(colleague.id);
  });

  it("refuses to convert a contact whose postal code nobody delivers to", async () => {
    current = null;
    const { inquiry } = await inquiriesService.createOrFold({ phone: phone(), fullName: "Omar", sourceKey: "website" });
    await h.db.update(s.inquiries).set({ organizationId: orgId } as never).where(eq(s.inquiries.id, inquiry.id));
    current = sessionFor(admin.id, orgId);
    await expect(inquiriesService.convert(inquiry.id, { contact: { fullName: "Omar", phone: "+16475550000", email: "omar@x.com", postalCode: "Z9Z 9Z9" }, selections: { persons: 1 } } as never)).rejects.toThrow(/deliver to/);
  });
});
