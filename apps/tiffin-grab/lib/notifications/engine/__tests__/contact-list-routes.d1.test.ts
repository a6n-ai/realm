import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import {
  addContactListMembers,
  createContactList,
  createContactListFromSegment,
  createContactListFromSegmentSchema,
  createContactListSchema,
  deleteContactList,
  getContactListMember,
  importContactListMembers,
  importMappingSchema,
  listContactListMembers,
  listContactLists,
  manualContactSchema,
  MAX_IMPORT_BYTES,
  resyncContactList,
} from "../contact-list-routes.d1";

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
      email: `clr_${k}@example.com`,
      phone: `+1403${String(6000000 + (phoneSeq += 1)).slice(-7)}`,
      name: `User ${k}`,
      bauthCreatedAt: new Date(),
      bauthUpdatedAt: new Date(),
      ...over,
    } as never)
    .returning())[0]!;

describe("contact-list-routes on D1", () => {
  it("creates lists, normalizes and deduplicates manual/CSV members, and recounts memberCount", async () => {
    const k = tag();
    const consentAt = Date.now() - 10_000;
    const parsedList = createContactListSchema.parse({
      name: `VIP ${k}`,
      consentSource: "express_optin",
      consentAt,
      consentNote: "Checkout opt-in",
    });
    const { publicId } = await createContactList(h.db, parsedList);
    expect(publicId).toMatch(/^ctl_/);

    const lists = await listContactLists(h.db);
    expect(lists.find((l) => l.publicId === publicId)).toMatchObject({
      name: `VIP ${k}`,
      consentSource: "express_optin",
      consentAt,
      consentNote: "Checkout opt-in",
      memberCount: 0,
      isSegment: false,
    });

    // Add email-only and multiple phone-only contacts (NULL emails must not collide).
    const c1 = manualContactSchema.parse({ name: "Alice", email: `  Alice.${k}@Example.com  ` });
    const c2 = manualContactSchema.parse({ name: "Bob", phone: "+14035550101" });
    const c3 = manualContactSchema.parse({ name: "Cara", phone: "+14035550102" });
    expect(await addContactListMembers(h.db, publicId, [c1, c2, c3])).toEqual({ imported: 3 });

    // Re-adding Alice with different casing is deduplicated cleanly.
    expect(
      await addContactListMembers(h.db, publicId, [{ name: "Alice Dup", email: `alice.${k}@example.com` }]),
    ).toEqual({ imported: 0 });
    expect(await addContactListMembers(h.db, "ctl_missing", [c1])).toMatchObject({ status: 404 });

    const members = await listContactListMembers(h.db, publicId);
    expect(members).toHaveLength(3);
    expect(members!.map((m) => m.name)).toEqual(["Alice", "Bob", "Cara"]);
    expect(await getContactListMember(h.db, members![0]!.publicId)).toMatchObject({
      name: "Alice",
      email: `alice.${k}@example.com`,
    });
    expect(await getContactListMember(h.db, "clm_missing")).toBeNull();
    expect(await listContactListMembers(h.db, "ctl_missing")).toBeNull();

    // CSV import: validation guards + valid/rejected + duplicate skip.
    const mapping = importMappingSchema.parse({ name: "Name", email: "Email" });
    const bigFile = new File([new Uint8Array(MAX_IMPORT_BYTES + 1)], "big.csv", { type: "text/csv" });
    expect(await importContactListMembers(h.db, publicId, bigFile, mapping)).toMatchObject({ status: 413 });
    const smallFile = new File(["Name,Email\n"], "empty.csv", { type: "text/csv" });
    expect(await importContactListMembers(h.db, publicId, smallFile, { name: "" })).toMatchObject({ status: 400 });
    expect(await importContactListMembers(h.db, publicId, smallFile, { name: "Name" })).toMatchObject({ status: 400 });
    expect(await importContactListMembers(h.db, "ctl_missing", smallFile, mapping)).toMatchObject({ status: 404 });

    const csv = [
      "Name,Email,City",
      `Alice Again,alice.${k}@example.com,Calgary`,
      `Dan,dan.${k}@example.com,Edmonton`,
      "Bad Row,not-an-email,Banff",
    ].join("\n");
    const csvFile = new File([csv], "contacts.csv", { type: "text/csv" });
    const imported = await importContactListMembers(h.db, publicId, csvFile, mapping);
    if ("error" in imported) throw new Error(imported.error);
    expect(imported.imported).toBe(1);
    expect(imported.rejected).toHaveLength(1);

    const [updatedList] = await h.db.select().from(s.contactList).where(eq(s.contactList.id, publicId));
    expect(updatedList!.memberCount).toBe(4);
  });

  it("snapshots segments (>100 users) and resyncs additively without dropping existing members", async () => {
    const k = tag();
    const users = [];
    for (let i = 0; i < 105; i++) {
      users.push(await seedUser(`${k}_seg_${i}`));
    }
    const extra = await seedUser(`${k}_extra`);

    const initialIds = users.map((u) => u.id);
    let currentIds = initialIds;
    const deps = { resolveSegment: async () => currentIds };

    const input = createContactListFromSegmentSchema.parse({
      name: `High Spenders ${k}`,
      consentSource: "purchase",
      consentAt: Date.now() - 5_000,
      segment: { minOrderCount: 2 },
    });
    const created = await createContactListFromSegment(h.db, deps, input);
    expect(created.imported).toBe(105);

    const lists = await listContactLists(h.db);
    expect(lists.find((l) => l.publicId === created.publicId)).toMatchObject({
      isSegment: true,
      memberCount: 105,
    });

    // Simulate user[0] dropping out and `extra` qualifying on resync: existing members stay.
    currentIds = [...initialIds.slice(1), extra.id];
    const resynced = await resyncContactList(h.db, deps, created.publicId);
    expect(resynced).toEqual({ imported: 1 });
    expect(await listContactListMembers(h.db, created.publicId)).toHaveLength(106);

    // Resync rejects non-segment and missing lists.
    const staticList = await createContactList(h.db, {
      name: `Static ${k}`,
      consentSource: "express_optin",
      consentAt: Date.now(),
    });
    expect(await resyncContactList(h.db, deps, staticList.publicId)).toMatchObject({ status: 400 });
    expect(await resyncContactList(h.db, deps, "ctl_missing")).toMatchObject({ status: 404 });
  });

  it("blocks deleting a list used by any campaign (exact id match) and deletes unused lists atomically", async () => {
    const k = tag();
    const listA = await createContactList(h.db, {
      name: `Used ${k}`,
      consentSource: "express_optin",
      consentAt: Date.now(),
    });
    const listB = await createContactList(h.db, {
      name: `Unused ${k}`,
      consentSource: "express_optin",
      consentAt: Date.now(),
    });
    await addContactListMembers(h.db, listB.publicId, [{ name: "Keep Cleanup", email: `del_${k}@example.com` }]);

    // Campaign uses listA.publicId AND a fake id whose prefix resembles listB shouldn't block listB.
    await h.db.insert(s.campaign).values({
      name: `Uses A ${k}`,
      channels: ["email"],
      audience: { listIds: [listA.publicId, `${listB.publicId}_suffix`] },
      status: "cancelled",
    } as never);

    expect(await deleteContactList(h.db, listA.publicId)).toEqual({
      error: "This list has been used in a campaign and can't be deleted",
      status: 409,
    });
    expect(await deleteContactList(h.db, listB.publicId)).toEqual({ ok: true });
    expect(await listContactListMembers(h.db, listB.publicId)).toBeNull();
    expect(await h.db.select().from(s.contactListMember).where(eq(s.contactListMember.listId, listB.publicId))).toEqual([]);
    expect(await deleteContactList(h.db, "ctl_missing")).toMatchObject({ status: 404 });
  });
});
