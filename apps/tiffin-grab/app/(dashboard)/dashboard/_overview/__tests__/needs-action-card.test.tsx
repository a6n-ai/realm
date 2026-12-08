// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("@/lib/today/today.service", () => ({
  getTodayCounts: async () => ({
    byKind: { payment: 0, missed: 0, ticket: 0, renewal: 0, lookout: 0, inquiry: 0 },
    toVerify: 0,
    openTickets: 0,
    overdueTickets: 0,
    endingPlans: 0,
    missed: 0,
  }),
  listReviewPayments: async () => [],
}));
vi.mock("@/lib/optimoroute/config", () => ({ getOptimoRouteStatus: async () => ({ installed: false, hasApiKey: false }) }));
vi.mock("@/lib/optimoroute/push-status", () => ({ nextRoutePushStatus: async () => null }));
const health = vi.hoisted(() => ({ weeks: 0 }));
vi.mock("@/lib/menu/menu.service", () => ({
  menuService: { listWeeks: async (t: string) => (t === "healthy" && health.weeks ? [{ weekStart: "2026-11-16", status: "released", publicId: "mw_old" }] : []) },
}));
const unfixable = vi.hoisted(() => ({ rows: [] as { deliveryId: bigint; orderPublicId: string; deliveryDate: string; state: string }[] }));
vi.mock("@/lib/menu/meal-fill.service", () => ({ listUnfixable: async () => unfixable.rows }));
vi.mock("../push-day-button", () => ({ PushDayButton: () => null }));
vi.mock("../verify-payment-button", () => ({ VerifyPaymentButton: () => null }));

const { NeedsActionCardView } = await import("../needs-action-card");
const { needsActionData } = await import("@/lib/overview/overview.page-data");

type Props = Parameters<typeof needsActionData>;
const NeedsActionCard = async (p: { visible: Props[0]; today: string; seesAll: boolean; perms: Props[3] }) => (
  <NeedsActionCardView data={await needsActionData(p.visible, p.today, p.seesAll, p.perms)} />
);

afterEach(() => {
  cleanup();
  unfixable.rows = [];
});

describe("NeedsActionCard", () => {
  it("marks a clear area with a tone badge and no icon", async () => {
    const perms = { orders: true, delivery: false, payments: false, tickets: false, menus: false, editMenus: false };
    render(await NeedsActionCard({ visible: "all", today: "2026-11-20", seesAll: false, perms }));
    const clear = screen.getAllByText("clear");
    expect(clear).toHaveLength(2);
    for (const badge of clear) expect(badge.querySelector("svg")).toBeNull();
  });

  it("shows a meal line linking to the first order only when deliveries need dishes", async () => {
    unfixable.rows = [
      { deliveryId: 1n, orderPublicId: "ord_a", deliveryDate: "2026-11-22", state: "no-menu" },
      { deliveryId: 2n, orderPublicId: "ord_b", deliveryDate: "2026-11-23", state: "over" },
    ];
    const perms = { orders: true, delivery: false, payments: false, tickets: false, menus: false, editMenus: false };
    render(await NeedsActionCard({ visible: "all", today: "2026-11-20", seesAll: false, perms }));
    expect(screen.getByText("2 meal deliveries need dishes")).toBeTruthy();
    expect(screen.getByText("Open").closest("a")?.getAttribute("href")).toBe("/dashboard/orders/ord_a");
  });

  it("hides the meal line without order read", async () => {
    unfixable.rows = [{ deliveryId: 1n, orderPublicId: "ord_a", deliveryDate: "2026-11-22", state: "no-menu" }];
    const perms = { orders: false, delivery: false, payments: false, tickets: true, menus: false, editMenus: false };
    render(await NeedsActionCard({ visible: "all", today: "2026-11-20", seesAll: false, perms }));
    expect(screen.queryByText(/meal deliver/)).toBeNull();
  });

  it("adds an unreleased Health line for next Monday only once a Health menu week exists", async () => {
    const perms = { orders: false, delivery: false, payments: false, tickets: false, menus: true, editMenus: true };
    render(await NeedsActionCard({ visible: "all", today: "2026-11-20", seesAll: false, perms }));
    expect(screen.queryByText("Next Health menu not released")).toBeNull();
    cleanup();
    health.weeks = 1;
    render(await NeedsActionCard({ visible: "all", today: "2026-11-20", seesAll: false, perms }));
    expect(screen.getByText("Next Health menu not released")).toBeTruthy();
    // The Indian line and the Health line name the same Monday.
    expect(screen.getAllByText(/week of Mon, Nov 23/)).toHaveLength(2);
    health.weeks = 0;
  });
});
