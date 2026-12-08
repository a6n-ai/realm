import { describe, expect, it, vi } from "vitest";

// A server function is its handler here: what it returns is what reaches the browser.
vi.mock("@tanstack/react-start", () => {
  const chain = { validator: () => chain, handler: (fn: unknown) => fn };
  return { createServerFn: () => chain };
});
vi.mock("../lib/guarded", () => ({ guard: vi.fn() }));
let releaseList = () => {};
const pendingInvites = vi.fn(async () => 3);
vi.mock("@/lib/customers/customers-list.page-data", () => ({
  customersFrame: async () => ({ tab: "all", canFinance: true, dateBy: "joined" }),
  customerStats: async () => [],
  customerListData: () => new Promise((resolve) => (releaseList = () => resolve({ rows: [] }))),
  newCustomerData: async () => null,
  pendingInvites,
}));

const { loadCustomersList } = await import("../lib/customers.fns");
const load = loadCustomersList as unknown as (a: { data: object }) => Promise<{ invites: Promise<number> }>;

describe("customers list loader", () => {
  it("counts pending invites alongside the list, not after it", async () => {
    const out = load({ data: {} });
    await vi.waitFor(() => expect(pendingInvites).toHaveBeenCalled());
    releaseList();
    await expect((await out).invites).resolves.toBe(3);
  });
});
