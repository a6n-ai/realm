import { beforeEach, describe, expect, it, vi } from "vitest";

// Meta Purchase skips renewals. Whether a checkout is one comes from the plan actually picked, not a client flag:
// a running plan in ANOTHER food category makes the new plan a first purchase.
const createOrder = vi.fn(async (..._a: unknown[]) => ({ deploymentId: "SUB-XXXXXX", publicId: "ord_x" }));
const lastRunningTiffinDate = vi.fn(async (..._a: unknown[]) => null as string | null);

vi.mock("@/db/client", () => ({ db: {} }));
vi.mock("@/lib/orders/order-window", () => ({ lastRunningTiffinDate: (...a: unknown[]) => lastRunningTiffinDate(...a) }));
vi.mock("@/lib/catalog/load", () => ({
  loadCatalogSnapshot: async () => ({ zones: [], plans: [{ key: "veg", foodCategory: "tiffin" }, { key: "fit", foodCategory: "health" }] }),
}));
vi.mock("@/lib/catalog/zone-match", () => ({ findZone: async () => ({ name: "Downtown" }) }));
vi.mock("@/lib/orders/create-order", () => ({ assertOnePerson: () => {}, createOrder: (...a: unknown[]) => createOrder(...a) }));
vi.mock("@/lib/services/users.service", () => ({ usersService: { updateContact: async () => ({}) } }));
vi.mock("@foundry/places", () => ({ resolveAndPersist: async () => null }));
vi.mock("@/lib/landing/inquiry-intake", () => ({ recordWebsiteInquiry: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => ({ user: { id: "usr_7", email: "priya@example.com" } }) }));
vi.mock("@/lib/auth", () => ({ auth: { api: { sendVerificationEmail: vi.fn() } } }));
vi.mock("@/lib/auth/public-write-guard", () => ({ guardPublicWrite: async () => {} }));
vi.mock("@/lib/tenant/resolve-request-org", () => ({ resolveRequestOrg: async () => null }));
vi.mock("@/lib/services/customers.service", () => ({ sendAccountSetupEmail: vi.fn() }));
vi.mock("@/lib/services/session-service", () => ({ currentUserId: async () => 7n }));
vi.mock("@/lib/services/contact-on-file", () => ({ getContactOnFile: async () => ({ fullName: "Priya Shah" }) }));

const { confirmSubscription } = await import("../actions");

const input = (planKey: string, extra: object = {}) => ({
  planKey,
  selections: { mealSizeId: "msz_1", frequencyKey: "custom_mon", persons: 1, mealSlots: ["lunch"], includeSaturday: false, includeSunday: false, durationWeeks: 1, startDate: "2026-07-20" },
  contact: { fullName: "Priya Shah", phone: "+14165551234", email: "priya@example.com", addressLine: "10 King St W", addressUnit: "", city: "Toronto", postalCode: "M5H 1A1" },
  ...extra,
}) as unknown as Parameters<typeof confirmSubscription>[0];

const eligible = () => (createOrder.mock.calls.at(-1)![1] as { metaPurchaseEligible: boolean }).metaPurchaseEligible;

describe("confirmSubscription derives the Meta renewal flag from the picked plan's category", () => {
  beforeEach(() => {
    createOrder.mockClear();
    lastRunningTiffinDate.mockReset();
  });

  it("a first purchase in a new category stays eligible while another category runs", async () => {
    lastRunningTiffinDate.mockImplementation(async (_tx, _uid, category) => (category === "tiffin" ? "2026-08-01" : null));
    await confirmSubscription(input("fit"));
    expect(lastRunningTiffinDate).toHaveBeenCalledWith(expect.anything(), 7n, "health");
    expect(eligible()).toBe(true);
  });

  it("a plan whose own category is running counts as a renewal, with no client flag", async () => {
    lastRunningTiffinDate.mockResolvedValue("2026-08-01");
    await confirmSubscription(input("veg"));
    expect(eligible()).toBe(false);
  });

  it("never takes the staff-only lead owner or rep coupon from the request", async () => {
    await confirmSubscription(input("veg", { currentOwner: 1n, repCoupon: { code: "REP", requestedAmount: 50 } }));
    expect(createOrder.mock.calls.at(-1)![0]).toMatchObject({ currentOwner: null, repCoupon: null });
  });

  it("the wizard's renew origin still marks a renewal", async () => {
    lastRunningTiffinDate.mockResolvedValue(null);
    await confirmSubscription(input("veg", { planRenewal: true }));
    expect(eligible()).toBe(false);
  });
});
