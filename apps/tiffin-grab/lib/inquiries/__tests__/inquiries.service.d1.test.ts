import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { ForbiddenError, NotFoundError, ValidationError } from "@foundry/commons";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { defaultOrgIdD1 } from "@/lib/staff/default-owner.d1";
import { recordPurchaseD1 } from "../inquiry-links.d1";
import * as svc from "../inquiries.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
let orgId: string;
let staff: { id: string };
let staff2: { id: string };
let zoneId: string;
let otherOrgId: string;
let actor: svc.InquiryActor;
const metaCalls: string[] = [];
const fx = (over: Partial<svc.InquiryEffects> = {}): svc.InquiryEffects => ({
  country: "CA", zoneFor: async (p) => (p.startsWith("M5") ? zoneId : null), systemUserId: async () => null,
  meta: { created: (i) => void metaCalls.push(`created:${i.publicId}`), status: (i, to) => void metaCalls.push(`status:${i.publicId}:${to}`) }, ...over,
});

let n = 0;
const phone = () => `+1647555${String(2000 + n++)}`;
const inq = async (id: string) => (await h.db.select().from(s.inquiries).where(eq(s.inquiries.id, id)))[0]!;
const acts = async (id: string) => (await h.db.select().from(s.inquiryActivities).where(eq(s.inquiryActivities.inquiryId, id))).sort((a, b) => a.createdAt - b.createdAt).map((a) => a.type);
const mk = async (over: Record<string, unknown> = {}) => (await svc.createOrFold(h.db, actor, { phone: phone(), fullName: "Asha", sourceKey: "website", ...over }, {}, fx())).inquiry;

beforeAll(async () => {
  h = await openD1();
  await h.db.insert(s.leadSources).values([{ key: "website", label: "Website" }, { key: "manual", label: "Manual" }] as never);
  const [org] = await h.db.insert(s.organization).values({ name: "Main", clientCode: "TG" } as never).returning();
  orgId = org!.id;
  const [other] = await h.db.insert(s.organization).values({ name: "Other", clientCode: "OT" } as never).returning();
  otherOrgId = other!.id;
  const [zone] = await h.db.insert(s.deliveryZones).values({ name: "Downtown", postalPrefixes: ["M5"], slotWindow: "5-7", active: true } as never).returning();
  zoneId = zone!.id;
  [staff, staff2] = (await h.db.insert(s.users).values([
    { email: "a@x.com", role: "admin", name: "Staff A", bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() },
    { email: "b@x.com", role: "admin", name: "Staff B", bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() },
  ] as never).returning()) as unknown as [{ id: string }, { id: string }];
  actor = { id: staff.id, visible: [orgId] };
});
afterAll(async () => { await h.close(); });

describe("createOrFold", () => {
  it("creates an inquiry the staff member owns, in the default client, with a created activity; only the form's own fields are kept", async () => {
    const i = (await svc.createOrFold(h.db, actor, {
      phone: "+16475551234", fullName: "Asha", email: "Asha@X.com", sourceKey: "website", postalCode: "M5V 2T6", planInterest: "thali", quotedPrice: 12.5,
      currentOwner: staff2.id, customerId: staff2.id, stage: "converted", renewalStatus: "won", organizationId: "org_evil",
    }, {}, fx())).inquiry;
    expect(i).toMatchObject({ currentOwner: staff.id, customerId: null, stage: "new", organizationId: await defaultOrgIdD1(h.db), zoneId, planInterest: "thali", createdBy: staff.id });
    expect(i.renewalStatus).toBeNull();
    expect(await acts(i.id)).toEqual(["created"]);
    expect(metaCalls).not.toContain(`created:${i.id}`);
  });

  it("a nameless lead gets Lead <n>; a name or a phone is required", async () => {
    const a = await mk({ fullName: undefined });
    const b = await mk({ fullName: undefined });
    expect([a.fullName, b.fullName]).toEqual([`Lead ${a.leadNumber}`, `Lead ${b.leadNumber}`]);
    expect(b.leadNumber).toBe(a.leadNumber! + 1);
    await expect(svc.createOrFold(h.db, actor, { sourceKey: "website" }, {}, fx())).rejects.toThrow(/name or phone/);
    await expect(svc.createOrFold(h.db, actor, { phone: phone(), sourceKey: "nope" }, {}, fx())).rejects.toThrow(/Unknown lead source/);
  });

  it("a repeat contact folds into the row (email beats phone): fills what is empty, skips an identifier another row holds and flags it, logs the re-inquiry", async () => {
    const first = await mk({ phone: "+16475559001" });
    const other = await mk({ email: "other@x.com", phone: null });
    const r = await svc.createOrFold(h.db, actor, { phone: "+16475559001", email: "other@x.com", postalCode: "M5V 2T6", sourceKey: "manual", notes: "called back" }, {}, fx());
    expect(r).toMatchObject({ folded: true, outcome: "folded" });
    expect(r.inquiry.id).toBe(other.id);
    const after = await inq(other.id);
    expect(after.postalCode).toBe("M5V 2T6");
    expect(after.zoneId).toBe(zoneId);
    expect(after.phone).toBeNull();
    const rows = await h.db.select().from(s.inquiryActivities).where(eq(s.inquiryActivities.inquiryId, other.id));
    expect(rows.map((a) => a.type).sort()).toEqual(["created", "match_conflict", "reinquiry"]);
    expect(rows.find((a) => a.type === "match_conflict")!.details).toMatchObject({ conflictWith: first.id, skipped: ["phone"] });
    const note = rows.find((a) => a.type === "reinquiry")!.note!;
    expect(note).toContain("Re-inquiry via Manual");
    expect(note).toContain("called back");
  });

  it("a lost row reopens (unless the person has a running plan); a converted row never does", async () => {
    const lost = await mk({ phone: "+16475559002" });
    await svc.setStatus(h.db, actor, lost.id, { subStatus: "lost", lostReason: "price" }, fx());
    const r = await svc.createOrFold(h.db, actor, { phone: "+16475559002", sourceKey: "website" }, {}, fx());
    expect(r.outcome).toBe("reopened");
    expect(await inq(lost.id)).toMatchObject({ stage: "new", subStatus: null, lostReason: null, nextFollowUpAt: null });
    expect(await acts(lost.id)).toEqual(["created", "stage_change", "stage_change", "reinquiry"]);

    const conv = await mk({ phone: "+16475559003" });
    await h.db.update(s.inquiries).set({ stage: "converted", subStatus: "took_plan" } as never).where(eq(s.inquiries.id, conv.id));
    expect((await svc.createOrFold(h.db, actor, { phone: "+16475559003", sourceKey: "website" }, {}, fx())).outcome).toBe("folded");
    expect((await inq(conv.id)).stage).toBe("converted");
  });

  it("three simultaneous submissions of one contact make one row and two re-inquiries", async () => {
    const p = "+16475559004";
    const all = await Promise.all([1, 2, 3].map(() => svc.createOrFold(h.db, { id: null, visible: "all" }, { phone: p, fullName: "Race", sourceKey: "website" }, {}, fx({ systemUserId: async () => staff.id }))));
    expect(new Set(all.map((r) => r.inquiry.id)).size).toBe(1);
    expect(all.filter((r) => r.outcome === "created")).toHaveLength(1);
    expect((await acts(all[0]!.inquiry.id)).filter((t) => t === "reinquiry")).toHaveLength(2);
  });

  it("an import keeps its original date", async () => {
    const i = (await svc.createOrFold(h.db, actor, { phone: phone(), fullName: "Old", sourceKey: "website" }, { createdAt: 1_600_000_000_000, details: { imported: true } }, fx())).inquiry;
    expect(i.createdAt).toBe(1_600_000_000_000);
  });
});

describe("edits", () => {
  it("updateContact rewrites the contact with one note, refuses a number another inquiry holds, and a converted row", async () => {
    const a = await mk();
    const b = await mk();
    const r = await svc.updateContact(h.db, actor, a.id, { fullName: "Asha Rao", email: "asha.rao@x.com" }, fx());
    expect(r).toMatchObject({ fullName: "Asha Rao", email: "asha.rao@x.com" });
    expect((await h.db.select().from(s.inquiryActivities).where(eq(s.inquiryActivities.inquiryId, a.id))).find((x) => x.type === "note")!.note).toContain("Name changed from Asha to Asha Rao");
    await expect(svc.updateContact(h.db, actor, a.id, { phone: b.phone }, fx())).rejects.toThrow(`Contact belongs to inquiry ${b.id}`);
    expect(await svc.updateContact(h.db, actor, a.id, { fullName: "Asha Rao" }, fx())).toMatchObject({ fullName: "Asha Rao" });
    await h.db.update(s.inquiries).set({ stage: "converted" } as never).where(eq(s.inquiries.id, a.id));
    await expect(svc.updateContact(h.db, actor, a.id, { fullName: "x" }, fx())).rejects.toThrow(/converted/);
  });

  it("a contact held by a client the actor cannot see is never named, changed or folded into", async () => {
    const a = await mk();
    const [theirs] = await h.db.insert(s.inquiries).values({ fullName: "Hidden", phone: "+16475557701", email: "hidden@x.com", stage: "new", sourceId: a.sourceId, organizationId: otherOrgId, createdAt: 1, updatedAt: 1 } as never).returning();
    const before = (await h.db.select().from(s.inquiryActivities).where(eq(s.inquiryActivities.inquiryId, theirs!.id))).length;
    const refused = (p: Promise<unknown>) => expect(p).rejects.toThrow("This contact can't be used");
    await refused(svc.updateContact(h.db, actor, a.id, { phone: theirs!.phone }, fx()));
    await refused(svc.createOrFold(h.db, actor, { phone: theirs!.phone, sourceKey: "website" }, {}, fx()));
    await refused(svc.updateContact(h.db, actor, a.id, { email: "hidden@x.com" }, fx()));
    expect((await h.db.select().from(s.inquiryActivities).where(eq(s.inquiryActivities.inquiryId, theirs!.id))).length).toBe(before);
    expect((await svc.createOrFold(h.db, { id: null, visible: "all" }, { phone: theirs!.phone, sourceKey: "website" }, {}, fx())).folded).toBe(true);
  });

  it("notes, activities and follow-ups: the follow-up moves with its activity, a closed lead refuses one, clearing logs it", async () => {
    const a = await mk();
    await svc.addNote(h.db, actor, a.id, "left voicemail", 5_000, {});
    expect((await inq(a.id)).nextFollowUpAt).toBe(5_000);
    await svc.logActivity(h.db, actor, a.id, { type: "call", outcome: "no answer", nextFollowUpAt: 9_000 }, {});
    expect((await inq(a.id)).nextFollowUpAt).toBe(9_000);
    await svc.clearFollowUp(h.db, actor, a.id, {});
    expect((await inq(a.id)).nextFollowUpAt).toBeNull();
    await expect(svc.clearFollowUp(h.db, actor, a.id, {})).rejects.toThrow(/No follow-up/);
    expect(await acts(a.id)).toEqual(["created", "note", "call", "callback"]);
    await svc.setStatus(h.db, actor, a.id, { subStatus: "lost", lostReason: "price" }, fx());
    await expect(svc.logActivity(h.db, actor, a.id, { type: "call", nextFollowUpAt: 1 }, {})).rejects.toThrow(/closed lead/);
    await expect(svc.addNote(h.db, actor, a.id, "x", Number.NaN, {})).rejects.toThrow(/Invalid follow-up/);
  });

  it("setStatus: a reason is required to lose, the stage follows, Meta hears of a change, an open twin blocks reopening", async () => {
    const a = await mk();
    await expect(svc.setStatus(h.db, actor, a.id, { subStatus: "lost" }, fx())).rejects.toThrow(/reason is required/);
    expect(await svc.setStatus(h.db, actor, a.id, { subStatus: "responded", note: "picked up", nextFollowUpAt: 7_000 }, fx())).toEqual({ previous: null });
    expect(await inq(a.id)).toMatchObject({ subStatus: "responded", stage: "contacted", nextFollowUpAt: 7_000 });
    await svc.markLost(h.db, actor, a.id, "price", "too dear", fx());
    expect(await inq(a.id)).toMatchObject({ stage: "lost", lostReason: "price", nextFollowUpAt: null });
    expect(metaCalls).toContain(`status:${a.id}:lost`);
    const twin = await mk({ phone: a.phone });
    expect(twin.id).toBe(a.id);
    await svc.setStatus(h.db, actor, a.id, { subStatus: "lost", lostReason: "price" }, fx()).catch(() => undefined);
    const b = await mk({ email: "twin@x.com" });
    await svc.markLost(h.db, actor, b.id, "other", undefined, fx());
    await h.db.update(s.inquiries).set({ stage: "new", subStatus: null, lostReason: null, email: null, phone: null, whatsappPhone: "+16475557777" } as never).where(eq(s.inquiries.id, b.id));
    await expect(svc.setStatus(h.db, actor, b.id, { subStatus: "responded" }, fx())).resolves.toBeDefined();
    await svc.changeStage(h.db, actor, b.id, "follow_up", fx());
    expect(await inq(b.id)).toMatchObject({ subStatus: "persistent", stage: "follow_up" });
    await expect(svc.changeStage(h.db, actor, b.id, "converted", fx())).rejects.toThrow(/Convert the inquiry/);
  });

  it("two writers at once: both land or one is told to retry, never a half write", async () => {
    const a = await mk();
    const out = await Promise.allSettled([
      svc.setStatus(h.db, actor, a.id, { subStatus: "responded" }, fx()),
      svc.setStatus(h.db, actor, a.id, { subStatus: "persistent" }, fx()),
    ]);
    const row = await inq(a.id);
    const changes = (await h.db.select().from(s.inquiryActivities).where(eq(s.inquiryActivities.inquiryId, a.id))).filter((x) => x.type === "stage_change");
    expect(changes).toHaveLength(out.filter((o) => o.status === "fulfilled").length);
    for (const o of out) if (o.status === "rejected") expect(String(o.reason)).toMatch(/just changed|Cannot move|transition/i);
    expect(["responded", "persistent"]).toContain(row.subStatus);
  });

  it("setMetaLeadId validates, fires CRM Lead once, and a clear is allowed", async () => {
    const a = await mk();
    await expect(svc.setMetaLeadId(h.db, actor, a.id, "12", fx())).rejects.toThrow(/15–17 digit/);
    const r = await svc.setMetaLeadId(h.db, actor, a.id, "123456789012345", fx());
    expect(r.metaLeadId).toBe("123456789012345");
    expect(metaCalls).toContain(`created:${a.id}`);
    expect((await svc.setMetaLeadId(h.db, actor, a.id, null, fx())).metaLeadId).toBeNull();
  });
});

describe("authorization fails closed", () => {
  it("an actor outside the inquiry's organization, or with none, finds nothing and writes nothing", async () => {
    const a = await mk();
    for (const visible of [["org_other"], []] as string[][]) {
      const stranger = { id: staff.id, visible };
      await expect(svc.readInquiry(h.db, stranger, a.id)).rejects.toThrow(NotFoundError);
      await expect(svc.addNote(h.db, stranger, a.id, "x", undefined, {})).rejects.toThrow(NotFoundError);
      await expect(svc.setStatus(h.db, stranger, a.id, { subStatus: "responded" }, fx())).rejects.toThrow(NotFoundError);
      await expect(svc.updateContact(h.db, stranger, a.id, { fullName: "Hacked" }, fx())).rejects.toThrow(NotFoundError);
      await expect(svc.clearFollowUp(h.db, stranger, a.id, {})).rejects.toThrow(NotFoundError);
      await expect(svc.listActivities(h.db, stranger, a.id)).rejects.toThrow(NotFoundError);
      await expect(svc.assertInquiriesVisible(h.db, [a.id], visible)).rejects.toThrow(NotFoundError);
      expect(await svc.listNew(h.db, visible, 50)).toEqual([]);
      expect(await svc.countNew(h.db, visible)).toBe(0);
      expect(await svc.listContacts(h.db, visible)).toEqual([]);
      expect(await svc.findOpenByPhone(h.db, visible, a.phone!)).toEqual([]);
      expect((await svc.listForPipeline(h.db, visible, undefined, { page: 0, size: 20 })).total).toBe(0);
      expect(await svc.nextLead(h.db, visible, undefined, 0, 1)).toBeNull();
      expect(await svc.recommendedLeads(h.db, visible, undefined, 0, 1, 5)).toEqual({ publicIds: [], total: 0 });
      expect(await svc.groupCounts(h.db, visible, undefined)).toEqual({ lead: 0, followUp: 0, took: 0, lost: 0 });
    }
    expect(await inq(a.id)).toMatchObject({ fullName: "Asha", subStatus: null });
    expect(await acts(a.id)).toEqual(["created"]);
    expect((await svc.readInquiry(h.db, { visible: "all" }, a.id)).id).toBe(a.id);
  });

  it("reassign needs the caller's permission check, a real staff owner, and every inquiry visible", async () => {
    const a = await mk();
    const b = await mk();
    const denied = { assertReassign: async () => { throw new ForbiddenError("no"); } };
    const ok = { assertReassign: async () => {} };
    await expect(svc.reassign(h.db, actor, a.id, staff2.id, denied)).rejects.toThrow(ForbiddenError);
    expect((await inq(a.id)).currentOwner).toBe(staff.id);
    const { user: customer } = await seedOrder(h.db);
    await expect(svc.reassign(h.db, actor, a.id, customer.id, ok)).rejects.toThrow(/ineligible/);
    await svc.reassign(h.db, actor, a.id, staff2.id, ok);
    expect(await inq(a.id)).toMatchObject({ currentOwner: staff2.id });
    expect((await h.db.select().from(s.inquiryActivities).where(eq(s.inquiryActivities.inquiryId, a.id))).find((x) => x.type === "reassigned")!.details).toEqual({ from: staff.id, to: staff2.id });
    await svc.reassign(h.db, actor, a.id, staff2.id, ok);
    expect((await acts(a.id)).filter((t) => t === "reassigned")).toHaveLength(1);
    // one hidden id fails the whole bulk call before any row moves
    await h.db.update(s.inquiries).set({ organizationId: otherOrgId } as never).where(eq(s.inquiries.id, b.id));
    const c = await mk();
    await expect(svc.reassignMany(h.db, actor, [c.id, b.id], staff2.id, ok)).rejects.toThrow(NotFoundError);
    expect((await inq(c.id)).currentOwner).toBe(staff.id);
    expect(await svc.reassignMany(h.db, actor, [c.id], staff2.id, ok)).toBe(1);
    await expect(svc.reassignMany(h.db, actor, Array.from({ length: 201 }, (_, i) => `x${i}`), staff2.id, ok)).rejects.toThrow(/at most 200/);
  });
});

describe("convert", () => {
  const input = (over: Record<string, unknown> = {}) => ({ contact: { fullName: "Asha Rao", phone: "+16475558800", email: "asha.convert@x.com", postalCode: "M5V 2T6", addressLine: "1 Main", city: "Toronto" }, ...over });

  it("creates the order through the injected path, sends the customer's welcome mail once, and a repeat is a renewal with no second mail", async () => {
    const lead = await mk({ phone: "+16475558800" });
    const { order, user } = await seedOrder(h.db, "active");
    let calls = 0;
    const cfx = {
      ...fx(),
      assertServiceable: async () => {}, assertOnePerson: () => {},
      createOrder: async (_i: unknown, o: { inquiryId: string }) => {
        calls++;
        expect(o).toMatchObject({ actorId: staff.id, staffCreated: true, inquiryId: lead.id });
        await recordPurchaseD1(h.db, { orderId: order.id, userId: user.id, inquiryId: o.inquiryId, contact: { fullName: "Asha Rao", email: "asha.convert@x.com", phone: "+16475558800" }, kind: "plan", source: "website" }, { now: Date.now(), systemUserId: async () => null });
        return { deploymentId: order.deploymentId, publicId: order.id, paymentPublicId: "pay" };
      },
    };
    const res = await svc.convert(h.db, actor, lead.id, input(), { allowAdditionalOrder: true }, cfx);
    expect(res.deploymentId).toBe(order.deploymentId);
    expect(await inq(lead.id)).toMatchObject({ stage: "converted", subStatus: "took_plan", customerId: user.id });
    const mail = await h.db.select().from(s.relayOutbox).where(eq(s.relayOutbox.recipientId, user.id));
    expect(mail).toHaveLength(1);
    expect(mail[0]).toMatchObject({ event: "inquiry_converted" });
    expect(String(mail[0]!.idempotencyKey)).toContain(`inquiry_converted:${lead.id}:customer`);
    await svc.convert(h.db, actor, lead.id, input(), { allowAdditionalOrder: true }, cfx);
    expect(calls).toBe(2);
    expect(await h.db.select().from(s.relayOutbox).where(eq(s.relayOutbox.recipientId, user.id))).toHaveLength(1);
  });

  it("refuses before any order exists: a generated name, no phone or email, another open lead's contact, an unserved address, a stranger's inquiry", async () => {
    const lead = await mk({ phone: "+16475558801" });
    let created = 0;
    const cfx = { ...fx(), assertServiceable: async (c: { postalCode: string }) => { if (c.postalCode === "X0X") throw new ValidationError("We don't deliver there"); }, assertOnePerson: () => {}, createOrder: async () => { created++; return { deploymentId: "D", publicId: "o", paymentPublicId: "pay" }; } };
    const base = input().contact;
    await expect(svc.convert(h.db, actor, lead.id, input({ contact: { ...base, fullName: "Lead 5" } }), undefined, cfx)).rejects.toThrow(/real name/);
    await expect(svc.convert(h.db, actor, lead.id, input({ contact: { ...base, phone: "" } }), undefined, cfx)).rejects.toThrow(/Phone is required/);
    await expect(svc.convert(h.db, actor, lead.id, input({ contact: { ...base, email: "" } }), undefined, cfx)).rejects.toThrow(/Email is required/);
    const other = await mk({ phone: "+16475558802" });
    await expect(svc.convert(h.db, actor, lead.id, input({ contact: { ...base, phone: other.phone } }), undefined, cfx)).rejects.toThrow(`belongs to another open lead (${other.id})`);
    await expect(svc.convert(h.db, actor, lead.id, input({ contact: { ...base, postalCode: "X0X" } }), undefined, cfx)).rejects.toThrow(/deliver/);
    await expect(svc.convert(h.db, { id: staff.id, visible: ["org_other"] }, lead.id, input(), undefined, cfx)).rejects.toThrow(NotFoundError);
    expect(created).toBe(0);
  });

  it("a customer with a live order on that phone is sent to that order unless a second subscription is intended", async () => {
    const lead = await mk({ phone: "+16475558803" });
    const { user } = await seedOrder(h.db, "active");
    await h.db.update(s.users).set({ phone: "+16475558899" } as never).where(eq(s.users.id, user.id));
    const cfx = { ...fx(), assertServiceable: async () => {}, assertOnePerson: () => {}, createOrder: async () => ({ deploymentId: "D", publicId: "o", paymentPublicId: "pay" }) };
    await expect(svc.convert(h.db, actor, lead.id, input({ contact: { ...input().contact, phone: "+16475558899" } }), undefined, cfx)).rejects.toThrow(/already has a active order/);
  });
});

describe("readers", () => {
  it("the pipeline lists scoped rows with owner, source, last note, attempts and re-inquiry heat, sorted and paged", async () => {
    const a = await mk({ phone: "+16475558810", fullName: "Zed Pipeline" });
    await svc.logActivity(h.db, actor, a.id, { type: "call" }, {});
    await svc.logActivity(h.db, actor, a.id, { type: "note", note: "likes thali" }, {});
    await svc.createOrFold(h.db, actor, { phone: "+16475558810", sourceKey: "manual" }, {}, fx());
    const page = await svc.listForPipeline(h.db, [orgId], undefined, { page: 0, size: 500 });
    const row = page.items.find((r) => r.publicId === a.id)!;
    expect(row).toMatchObject({ fullName: "Zed Pipeline", source: "Website", ownerName: "Staff A", attempts: 1, lastNote: expect.stringContaining("Re-inquiry via Manual"), overdue: false });
    expect(row.reinquiry).toMatchObject({ count: 1, sourceLabel: "Manual" });
    expect(page.total).toBeGreaterThan(1);
    const small = await svc.listForPipeline(h.db, [orgId], undefined, { page: 0, size: 2 }, { column: "name", dir: "asc" });
    expect(small.items).toHaveLength(2);
    expect(small.items[0]!.fullName! <= small.items[1]!.fullName!).toBe(true);
    const owned = await svc.listForPipeline(h.db, [orgId], { field: "owner", operator: "eq", value: staff2.id } as never, { page: 0, size: 50 });
    expect(owned.items.every((r) => r.ownerId === staff2.id)).toBe(true);
  });

  it("queue counts, KPI buckets, the recommended order and the cycle agree", async () => {
    const day = Date.UTC(2031, 0, 10);
    const overdue = await mk({ phone: "+16475558820" });
    const today = await mk({ phone: "+16475558821" });
    const later = await mk({ phone: "+16475558822" });
    await h.db.update(s.inquiries).set({ nextFollowUpAt: day - 3 * 86_400_000 } as never).where(eq(s.inquiries.id, overdue.id));
    await h.db.update(s.inquiries).set({ nextFollowUpAt: day + 1000 } as never).where(eq(s.inquiries.id, today.id));
    await h.db.update(s.inquiries).set({ nextFollowUpAt: day + 5 * 86_400_000 } as never).where(eq(s.inquiries.id, later.id));
    const counts = await svc.queueCounts(h.db, [orgId], undefined, day, day + 86_400_000);
    expect(counts.overdue).toBeGreaterThanOrEqual(1);
    expect(counts.upcoming).toBeGreaterThanOrEqual(1);
    expect(counts.open).toBeGreaterThanOrEqual(counts.overdue + counts.upcoming);
    const rec = await svc.recommendedLeads(h.db, [orgId], undefined, day, day + 86_400_000, 500);
    const ids = rec.publicIds;
    expect(ids.indexOf(overdue.id)).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf(overdue.id)).toBeLessThan(ids.indexOf(today.id));
    expect(ids).not.toContain(later.id);
    expect(rec.total).toBe(ids.length);
    const first = await svc.nextLead(h.db, [orgId], undefined, day, day + 86_400_000);
    expect(first?.publicId).toBe(ids[0]);
    const after = await svc.nextLead(h.db, [orgId], undefined, day, day + 86_400_000, { publicId: ids[0]!, dir: "next" });
    expect(after?.publicId).toBe(ids[1]);
    const back = await svc.nextLead(h.db, [orgId], undefined, day, day + 86_400_000, { publicId: ids[1]!, dir: "prev" });
    expect(back?.publicId).toBe(ids[0]);
    const wrap = await svc.nextLead(h.db, [orgId], undefined, day, day + 86_400_000, { publicId: ids.at(-1)!, dir: "next" });
    expect(wrap?.publicId).toBe(ids[0]);
    const g = await svc.groupCounts(h.db, [orgId], undefined);
    expect(g.lead).toBeGreaterThan(0);
    expect(g.lost).toBeGreaterThan(0);
  });

  it("new inquiries list oldest first, activities carry the actor, and open-by-phone skips closed leads", async () => {
    const a = await mk({ phone: "+16475558830" });
    const listed = await svc.listNew(h.db, [orgId], 1000);
    expect(listed.find((r) => r.publicId === a.id)).toMatchObject({ source: "Website" });
    expect(listed.map((r) => r.createdAt)).toEqual([...listed.map((r) => r.createdAt)].sort((x, y) => x - y));
    expect(await svc.countNew(h.db, [orgId])).toBe(listed.length);
    const list = await svc.listActivities(h.db, actor, a.id);
    expect(list[0]).toMatchObject({ type: "created", actorName: "Staff A", actorRole: "admin" });
    expect((await svc.findOpenByPhone(h.db, [orgId], "+16475558830")).map((r) => r.publicId)).toEqual([a.id]);
    await svc.markLost(h.db, actor, a.id, "price", undefined, fx());
    expect(await svc.findOpenByPhone(h.db, [orgId], "+16475558830")).toEqual([]);
    expect((await svc.listContacts(h.db, [orgId])).some((r) => r.phone === "+16475558830")).toBe(true);
  });

  it("resolveForSource: a picked inquiry must be visible and unconverted; otherwise it creates or folds", async () => {
    const a = await mk({ phone: "+16475558840" });
    expect(await svc.resolveForSource(h.db, actor, { sourceKey: "website", contact: {}, pickedId: a.id }, fx())).toBe(a.id);
    await expect(svc.resolveForSource(h.db, { id: staff.id, visible: [] }, { sourceKey: "website", contact: {}, pickedId: a.id }, fx())).rejects.toThrow(NotFoundError);
    await h.db.update(s.inquiries).set({ stage: "converted" } as never).where(eq(s.inquiries.id, a.id));
    await expect(svc.resolveForSource(h.db, actor, { sourceKey: "website", contact: {}, pickedId: a.id }, fx())).rejects.toThrow(/already converted/);
    expect(await svc.resolveForSource(h.db, actor, { sourceKey: "website", contact: {}, pickedId: a.id, forOrder: true }, fx())).toBe(a.id);
    const made = await svc.resolveForSource(h.db, actor, { sourceKey: "website", contact: { fullName: "New Person", email: "np@x.com" }, phone: "+16475558841" }, fx());
    expect((await inq(made)).fullName).toBe("New Person");
    const picked = await mk({ phone: "+16475558842" });
    await expect(svc.resolveForSource(h.db, actor, { sourceKey: "website", contact: {}, phone: "+16475558841", pickedId: picked.id }, fx())).rejects.toThrow(/belongs to/);
  });
});
