import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { contactListPageData, contactListsPageData } from "@/lib/notifications/contact-lists.page-data.d1";
import {
  addContactListMembers, createContactList, createContactListFromSegment, deleteContactList, getContactListMember, importContactListMembers, resyncContactList,
} from "../lists.d1";
import { fakeRelay } from "./fake-relay";

let h: Awaited<ReturnType<typeof openD1>>;
let relay: ReturnType<typeof fakeRelay>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });
beforeEach(() => { relay = fakeRelay(); });

const MAY = Date.UTC(2026, 4, 1);
const make = async (name = "Fair", consentSource: "express_optin" | "purchase" = "express_optin") => {
  const made = await createContactList(h.db, relay.client, { name, consentSource, consentAt: MAY });
  if ("error" in made) throw new Error(made.error);
  return made.publicId;
};

describe("contact lists in Relay", () => {
  it("adds people with the date the list's people agreed, not today", async () => {
    const id = await make();
    expect(await addContactListMembers(h.db, relay.client, id, [{ name: "Ann Lee", email: "Ann@x.test" }])).toEqual({ imported: 1 });
    expect(relay.lists.get(id)!.rows[0]).toMatchObject({ email: "ann@x.test", firstName: "Ann", lastName: "Lee", consentAt: MAY });
  });

  it("says why someone was not added", async () => {
    const id = await make();
    relay.blocked.add("stop@x.test");
    expect(await addContactListMembers(h.db, relay.client, id, [{ name: "S", email: "stop@x.test" }])).toMatchObject({ status: 409, error: expect.stringContaining("unsubscribed") });
    expect(await addContactListMembers(h.db, relay.client, id, [{ name: "Bo", phone: "123" }])).toMatchObject({ status: 400, error: expect.stringContaining("Bo") });
    expect(await addContactListMembers(h.db, relay.client, "lst_none", [{ name: "S", email: "a@x.test" }])).toEqual({ status: 404, error: "List not found" });
  });

  it("imports a file and names each row it left out by its row number", async () => {
    const id = await make();
    const csv = ["Name,Email,Phone", "Ann,ann@x.test,", ",no-name@x.test,", "Cy,,12", "Di,,6475550123"].join("\n");
    const res = await importContactListMembers(h.db, relay.client, id, new File([csv], "a.csv"), { name: "Name", email: "Email", phone: "Phone" });
    expect(res).toEqual({ imported: 2, suppressed: 0, rejected: [{ row: 2, reason: "missing name" }, { row: 3, reason: "invalid email or phone" }] });
  });

  it("keeps a filter, and Resync adds only new matches", async () => {
    const [a, b] = [(await seedOrder(h.db, "active")).user, (await seedOrder(h.db, "active")).user];
    let matches = [a.id];
    const deps = { resolveSegment: async () => matches } as never;
    const made = await createContactListFromSegment(h.db, relay.client, deps, { name: "Big", consentSource: "purchase", consentAt: MAY, segment: { minOrderCount: 1 } } as never);
    if ("error" in made) throw new Error(made.error);
    expect(made.imported).toBe(1);
    matches = [b.id];
    expect(await resyncContactList(h.db, relay.client, deps, made.publicId)).toEqual({ imported: 1 });
    expect(relay.emails(made.publicId)).toEqual([a.email, b.email].map((e) => e!.toLowerCase()).sort());
    expect(await resyncContactList(h.db, relay.client, deps, await make())).toMatchObject({ status: 400 });
  });

  it("deletes a list unless a campaign or a customer group needs it", async () => {
    const id = await make();
    relay.inUse.add(id);
    expect(await deleteContactList(h.db, relay.client, id)).toMatchObject({ status: 409, error: expect.stringContaining("campaign") });
    relay.inUse.clear();
    expect(await deleteContactList(h.db, relay.client, id)).toEqual({ ok: true });
    expect(await h.db.select().from(s.relayLists).where(eq(s.relayLists.listId, id))).toEqual([]);
  });

  it("finds a contact again only by the id the row had", async () => {
    const id = await make();
    await addContactListMembers(h.db, relay.client, id, [{ name: "Ann", email: "ann@x.test" }]);
    const member = relay.lists.get(id)!.rows[0]!.id;
    expect(await getContactListMember(relay.client, id, member, "ann@x.test")).toMatchObject({ email: "ann@x.test", name: "Ann" });
    expect(await getContactListMember(relay.client, id, "clm_other", "ann@x.test")).toBeNull();
  });
});

describe("the contact lists pages", () => {
  it("search, filter, sort and page the lists, and hide those a customer group rewrites", async () => {
    await make("Alpha");
    await make("Beta fair", "purchase");
    const hidden = await make("Hidden (customer group)");
    const [g] = await h.db.insert(s.customerGroups).values({ name: "Hidden", filters: {} } as never).returning();
    await h.db.update(s.relayLists).set({ groupId: g!.id } as never).where(eq(s.relayLists.listId, hidden));
    const names = async (search: Record<string, string>) => (await contactListsPageData(h.db, relay.client, { range: "all", ...search })).table.rows.map((r) => r.name);
    expect(await names({ sort: "name", dir: "asc" })).toEqual(["Alpha", "Beta fair"]);
    expect(await names({ q: "FAIR beta" })).toEqual(["Beta fair"]);
    expect(await names({ consentSource: "express_optin" })).toEqual(["Alpha"]);
    expect((await contactListsPageData(h.db, relay.client, { range: "all", size: "10", page: "2" })).table).toMatchObject({ rows: [], total: 2 });
    expect((await contactListsPageData(h.db, relay.client, { from: "2020-01-01", to: "2020-01-02" })).stats).toEqual({ lists: 0, contacts: 0 });
  });

  it("opens one list, or nothing when Relay has none", async () => {
    const id = await make("One");
    await addContactListMembers(h.db, relay.client, id, [{ name: "Ann", email: "ann@x.test" }]);
    expect(await contactListPageData(h.db, relay.client, id)).toMatchObject({ list: { name: "One", memberCount: 1, consentAt: MAY }, members: [{ email: "ann@x.test" }], nextCursor: null, paged: false });
    expect(await contactListPageData(h.db, relay.client, "lst_none")).toBeNull();
  });
});
