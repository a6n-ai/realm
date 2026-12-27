import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { retireFaqAction, saveFaqAction } from "@/app/(dashboard)/dashboard/settings/public-website/faq/actions";
import { seedRows } from "@/lib/deliveries/__tests__/calendar-fixture";
import { listAllFaqsD1, listPublicFaqsD1, saveFaqD1 } from "./faqs.service.d1";
import { publicPagesCache } from "./public-cache.shared";

// The real actions and service on D1; only who is signed in is faked.
const as = vi.hoisted(() => ({ db: null as unknown, visible: "all" as "all" | string[], activeOrg: null as string | null }));
vi.mock("@/db/d1/client", () => ({ get db() { return as.db; } }));
vi.mock("@/lib/actions/staff-action.d1", () => ({ staffAction: (_opts: unknown, fn: () => Promise<unknown>) => fn() }));
vi.mock("@/lib/auth/session.d1", () => ({ getSession: async () => ({ user: { id: "staff" }, session: { activeOrganizationId: as.activeOrg } }) }));
vi.mock("@/lib/auth/visible-orgs.d1", () => ({ resolveSessionVisibleOrgIds: async () => as.visible }));
vi.mock("@/lib/services/session-user.d1", () => ({ currentUserId: async () => null }));

const CLIENT_A = "org_a";
let h: Awaited<ReturnType<typeof openD1>>;
let clientB: string;
let sharedId: string;
let bId: string;

const signIn = (visible: "all" | string[], activeOrg: string | null) => Object.assign(as, { visible, activeOrg });
const edit = (publicId: string | null) => saveFaqAction({ publicId, question: "Changed", answer: "Changed", active: true });
const site = async (orgId: string | null) => {
  await publicPagesCache.evictAll();
  return (await listPublicFaqsD1(h.db, orgId, "tiffingrab")).map((f) => f.question);
};

beforeAll(async () => {
  h = await openD1();
  as.db = h.db;
  clientB = (await seedRows(h.db, [{ date: "2030-10-01" }])).org.id;
});
afterAll(async () => { await h.close(); });
beforeEach(async () => {
  await h.db.delete(s.publicFaqs);
  sharedId = (await saveFaqD1(h.db, "all", null, { question: "Shared", answer: "A" }, null)).publicId;
  bId = (await saveFaqD1(h.db, "all", null, { question: "B's own", answer: "A", organizationId: clientB }, null)).publicId;
});

describe("who may change an FAQ", () => {
  it("refuses client A's admin on client B's FAQ and on the shared one, and changes neither site", async () => {
    signIn([CLIENT_A], CLIENT_A);
    for (const id of [bId, sharedId]) {
      await expect(edit(id)).rejects.toThrow("FAQ not found");
      await expect(retireFaqAction(id)).rejects.toThrow("FAQ not found");
    }
    expect(await site(clientB)).toEqual(["B's own"]);
    expect(await site(null)).toEqual(["Shared"]);
  });

  it("refuses a new shared FAQ from staff with no client picked", async () => {
    signIn([], null);
    await expect(edit(null)).rejects.toThrow("every client");
    expect(await site(null)).toEqual(["Shared"]);
  });

  it("lets client B's admin add, edit and retire their own", async () => {
    signIn([clientB], clientB);
    await edit(bId);
    expect(await site(clientB)).toEqual(["Changed"]);
    await retireFaqAction(bId);
    expect(await site(clientB)).toEqual(["Shared"]);
    await saveFaqAction({ publicId: null, question: "New", answer: "A", active: true });
    expect(await site(clientB)).toEqual(["New"]);
    expect(await site(null)).toEqual(["Shared"]);
  });

  it("lets staff who see every client change and add shared FAQs", async () => {
    signIn("all", null);
    await edit(sharedId);
    await edit(bId);
    expect(await site(null)).toEqual(["Changed"]);
    expect(await site(clientB)).toEqual(["Changed"]);
    await edit(null);
    expect(await site(null)).toEqual(["Changed", "Changed"]);
  });

  it("marks shared FAQs as not editable for one client's staff", async () => {
    const editable = async (visible: "all" | string[]) => Object.fromEntries((await listAllFaqsD1(h.db, visible, "tiffingrab")).map((f) => [f.question, f.canEdit]));
    expect(await editable([clientB])).toEqual({ Shared: false, "B's own": true });
    expect(await editable([CLIENT_A])).toEqual({ Shared: false });
    expect(await editable("all")).toEqual({ Shared: true, "B's own": true });
  });
});
