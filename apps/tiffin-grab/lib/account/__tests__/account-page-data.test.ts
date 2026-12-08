import { beforeEach, describe, expect, it, vi } from "vitest";

const list = vi.fn(async () => [{ publicId: "adr_mine" }]);
const addressScopeFor = vi.fn(async (publicId: string) => ({ owner: publicId }));
const listSavedCards = vi.fn(async () => [{ id: "pm_mine" }]);
const hasGoogleLinked = vi.fn(async () => true);
const stripeRuntime = vi.fn(async (): Promise<object | null> => ({}));
vi.mock("@/lib/services/addresses.service", () => ({ addressService: { list }, addressScopeFor }));
vi.mock("@/lib/deliveries/address-drop-off.service", () => ({ dropOffsFor: vi.fn(async () => ({})) }));
vi.mock("@/lib/catalog/load", () => ({ loadCatalogSnapshot: vi.fn(async () => ({})) }));
vi.mock("@/lib/catalog/types", () => ({ toClientCatalog: () => ({ deliveryCharges: [] }) }));
vi.mock("@/lib/catalog/drop-off", () => ({ dropOffCatalog: () => ({ tags: [] }) }));
vi.mock("@/lib/tenant/resolve-request-org", () => ({ resolveRequestOrg: async () => null }));
vi.mock("@foundry/auth", () => ({ googleSignInEnabled: () => true }));
vi.mock("@/lib/payments/stripe", () => ({ stripeRuntime }));
vi.mock("@/lib/payments/payment-stripe", () => ({ listSavedCards }));
vi.mock("@/lib/auth/google-link", () => ({ hasGoogleLinked }));
vi.mock("@/components/customer/account/sections.config", () => ({
  sectionsForRole: (_role: string, opts: { cards?: boolean }) => ["profile", "address", "security", ...(opts.cards ? ["payment-methods"] : [])].map((key) => ({ key, slug: key })),
  sectionFromSlug: (slug: string | undefined, allowed: { slug: string }[]) => allowed.find((s) => s.slug === slug) ?? null,
}));

const { accountPageData } = await import("../account.page-data");
const user = { publicId: "usr_me", name: "Me", email: "me@example.com", pinHash: "secret-hash", allergens: "nuts, dairy", id: 7n } as never;

beforeEach(() => vi.clearAllMocks());

describe("accountPageData", () => {
  it("reads addresses, cards and the Google link for the session user only, each on its own section", async () => {
    await accountPageData(user, "user", "address");
    expect(addressScopeFor).toHaveBeenCalledWith("usr_me");
    expect(listSavedCards).not.toHaveBeenCalled();
    await accountPageData(user, "user", "payment-methods");
    expect(listSavedCards).toHaveBeenCalledWith("usr_me");
    await accountPageData(user, "user", "security");
    expect(hasGoogleLinked).toHaveBeenCalledWith("usr_me");
  });

  it("shows the default for an unknown section and reads nothing extra", async () => {
    const data = await accountPageData(user, "user", "nope");
    expect(data).toMatchObject({ activeKey: null, addresses: [], cards: [], google: null });
    for (const read of [list, listSavedCards, hasGoogleLinked]) expect(read).not.toHaveBeenCalled();
  });

  it("offers no payment methods without Stripe", async () => {
    stripeRuntime.mockResolvedValueOnce(null);
    expect(await accountPageData(user, "user", "payment-methods")).toMatchObject({ activeKey: null, cardsOn: false });
    expect(listSavedCards).not.toHaveBeenCalled();
  });

  it("sends no internal id and no PIN hash", async () => {
    const data = await accountPageData(user, "user", "security");
    const sent = JSON.stringify(data);
    expect(sent).not.toContain("secret-hash");
    expect(data.user).toMatchObject({ hasPin: true, allergens: ["nuts", "dairy"] });
    expect(data.user).not.toHaveProperty("id");
  });
});
