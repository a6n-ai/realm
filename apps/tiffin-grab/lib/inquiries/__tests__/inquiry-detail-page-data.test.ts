// @vitest-db
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NotFoundError } from "@foundry/commons";
import { inquiries, leadSources, leadSubsources, orders, users } from "@/db/schema";

const grants = new Set<string>();
vi.mock("@/lib/auth/guards", () => ({ can: async (p: Record<string, string[]>) => Object.entries(p).every(([r, actions]) => actions.every((a) => grants.has(`${r}:${a}`))) }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => ({ user: { id: "usr_me" } }) }));
vi.mock("@/lib/auth/visible-orgs", () => ({ resolveSessionVisibleOrgIds: async () => "all" }));
vi.mock("@/lib/settings", () => ({ getAppSettings: async () => ({ timezone: "America/Toronto", currency: "CAD" }) }));
vi.mock("@/lib/staff/reassign", () => ({ canReassign: async () => grants.has("member:update") }));
const listAssignableStaff = vi.fn(async () => [{ publicId: "usr_s", name: "Asha" }]);
vi.mock("@/lib/staff/assignable-staff", () => ({ listAssignableStaff }));
vi.mock("@/lib/services/customers.service", () => ({ findExistingByContact: async () => null }));
vi.mock("@/lib/catalog/load", () => ({ loadCatalogSnapshot: async () => ({}) }));
vi.mock("@/lib/menu/dish-categories.service", () => ({ dishCategoriesService: { enabledCategories: async () => [] } }));
vi.mock("@/app/(dashboard)/dashboard/_order/order-form-catalog", () => ({ orderFormCatalog: () => ({ plans: [], mealSizes: [], frequencies: [] }) }));
vi.mock("@/app/(dashboard)/dashboard/_leads/interest-prefill", () => ({ interestToPrefill: () => ({ prefill: {}, unmatched: [] }) }));

const orderQueries = vi.fn();
vi.mock("@/db/client", () => ({
  db: {
    select: () => ({
      from: (table: unknown) => {
        if (table === orders) orderQueries();
        const rows = table === orders ? [{ publicId: "ord_linked" }] : table === users ? [{ publicId: "usr_o", name: "Owner" }] : table === leadSources || table === leadSubsources ? [{ label: "Walk in" }] : table === inquiries ? [] : [];
        return { where: () => ({ limit: async () => rows }) };
      },
    }),
  },
}));

const inquiry = { id: 5n, publicId: "inq_1", fullName: "Ravi", phone: "+15550000000", email: null, sourceId: 1n, subSourceId: null, currentOwner: 9n, currentOrderId: 77n, stage: "new", subStatus: null, nextFollowUpAt: null, createdAt: 1 };
const activity = { id: 3n, publicId: "act_1", type: "note", note: "called", outcome: null, amount: null, nextFollowUpAt: null, fromStage: null, toStage: null, fromSubStatus: null, toSubStatus: null, createdAt: 2, createdBy: 9n, orderId: 77n, orderPublicId: "ord_round", orderRank: 3, details: null, actorName: "Asha", actorEmail: null, actorRole: "admin" };
const read = vi.fn(async () => inquiry);
const listActivities = vi.fn(async (): Promise<object[]> => [activity]);
const assertInquiriesVisible = vi.fn(async () => {});
vi.mock("@/lib/inquiries/inquiries.service", () => ({
  assertInquiriesVisible,
  inquiriesService: { read, listActivities, nextLead: async () => null },
}));

const { inquiryDetailData } = await import("../inquiry-detail.page-data");

beforeEach(() => {
  vi.clearAllMocks();
  grants.clear();
});

describe("inquiry detail page data", () => {
  it("answers null for an unknown or hidden inquiry", async () => {
    assertInquiriesVisible.mockRejectedValueOnce(new NotFoundError("inquiry"));
    expect(await inquiryDetailData("inq_nope")).toBeNull();
    expect(read).not.toHaveBeenCalled();
  });

  it("without order:read queries no order and sends no order field", async () => {
    const data = (await inquiryDetailData("inq_1"))!;
    expect(orderQueries).not.toHaveBeenCalled();
    expect(data.convertedOrderHref).toBeUndefined();
    expect(data.activities[0]!.orderRank).toBeNull();
    // A bigint (every internal id here) would make this throw.
    expect(JSON.stringify(data)).not.toContain("ord_");
  });

  it("sends of an activity's stored details only what the timeline reads", async () => {
    listActivities.mockResolvedValueOnce([
      { ...activity, details: { conflictWith: "inq_other", from: "usr_a" } },
      { ...activity, publicId: "act_2", type: "stage_change", details: { renewalStatusFrom: null, renewalStatusTo: "expected", reopened: true } },
    ]);
    const rows = (await inquiryDetailData("inq_1"))!.activities;
    expect(rows.map((r) => r.details)).toEqual([null, { renewalStatusFrom: null, renewalStatusTo: "expected" }]);
  });

  it("links the order with order:read, and offers reassignment only to those who may", async () => {
    grants.add("order:read");
    const data = (await inquiryDetailData("inq_1"))!;
    expect(data.convertedOrderHref).toBe("/dashboard/orders/ord_linked");
    expect(data.activities[0]).toMatchObject({ orderRank: 3, actor: { label: "Asha" } });
    expect(data.reassignStaff).toBeNull();
    expect(listAssignableStaff).not.toHaveBeenCalled();
    grants.add("member:update");
    expect((await inquiryDetailData("inq_1"))!.reassignStaff).toHaveLength(1);
  });
});
