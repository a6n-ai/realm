import { beforeEach, describe, expect, it, vi } from "vitest";

const grants = new Set<string>();
const ALL = ["menu:read", "menu:write", "order:read", "delivery:read", "finance:verify", "ticket:read"];
let visible: string[] | "all" = "all";
let coversAll = true;

const getOverviewSeries = vi.fn(async () => ({
  days: Array.from({ length: 14 }, (_, i) => ({ date: `2026-11-${String(i + 7).padStart(2, "0")}`, revenue: 999_777, orders: 1, tiffins: 2 })),
  mtdRevenue: 999_777,
  activePlans: 3,
  renewal: { rate: 40, prevRate: 30, renewed: 2, ended: 5 },
}));
const getDriverLanes = vi.fn(async () => []);
const getKitchenWeek = vi.fn(async () => []);
const getKitchenWeekDishes = vi.fn(async () => []);
vi.mock("@/lib/overview/overview.service", () => ({ getOverviewSeries, getDriverLanes, getKitchenWeek, getKitchenWeekDishes, staffFirstName: async () => "Asha" }));
const getTodayCounts = vi.fn(async () => ({ byKind: { payment: 4, missed: 1, ticket: 2, renewal: 1, lookout: 0, inquiry: 0 }, overdueTickets: 1 }));
const getTodayQueue = vi.fn(async (_v: unknown, _now: number, _kinds: string[]) => ({ items: [], failed: [] }));
const listReviewPayments = vi.fn(async () => [{ orderId: "ord_1", paymentId: "pay_1", amount: "120.00", method: "etransfer", reference: null, proofUrl: null, status: "pending", customer: "Ravi" }]);
vi.mock("@/lib/today/today.service", () => ({ getTodayCounts, getTodayQueue, listReviewPayments, coversAllOrgs: async () => coversAll }));
const listWeeks = vi.fn(async () => []);
vi.mock("@/lib/menu/menu.service", () => ({ menuService: { listWeeks } }));
vi.mock("@/lib/catalog/food-category-ref", () => ({ foodCategoryRef: async () => [{ key: "tiffin", name: "Indian", template: "weekdays", active: true }] }));
const dayServiceSummary = vi.fn(async () => ({ rows: [], labelsByCategory: new Map() }));
vi.mock("@/lib/menu/daily-labels.service", () => ({ dayServiceSummary }));
const getOptimoRouteStatus = vi.fn(async () => ({ installed: true, hasApiKey: true }));
vi.mock("@/lib/optimoroute/config", () => ({ getOptimoRouteStatus }));
const nextRoutePushStatus = vi.fn(async () => ({ date: "2026-11-21", pushed: 1, total: 3 }));
vi.mock("@/lib/optimoroute/push-status", () => ({ nextRoutePushStatus }));
vi.mock("@/lib/settings", () => ({ getAppSettings: async () => ({ timezone: "America/Toronto", cutoffHour: 17 }) }));
vi.mock("@/lib/auth/visible-orgs", () => ({ resolveSessionVisibleOrgIds: async () => visible }));
vi.mock("@/lib/auth/guards", () => ({ can: async (p: Record<string, string[]>) => Object.entries(p).every(([r, actions]) => actions.every((a) => grants.has(`${r}:${a}`))) }));
vi.mock("@/lib/dates/request-now", () => ({ requestNow: () => Date.parse("2026-11-20T15:00:00Z") }));

const { overviewPageData } = await import("../overview.page-data");

const session = { user: { id: "usr_1", email: "asha@example.test" } };
type Sections = Extract<Awaited<ReturnType<typeof overviewPageData>>, { state: "ok" }>["sections"];
type Loaded = Partial<{ [K in keyof Sections]: Awaited<NonNullable<Sections[K]>> }>;
async function load(search: { type?: string; week?: string } = {}) {
  const out = await overviewPageData(session, search);
  if (out.state !== "ok") return { out, sections: {} as Loaded };
  const entries = await Promise.all(Object.entries(out.sections).filter(([, p]) => p).map(async ([k, p]) => [k, await p] as const));
  return { out, sections: Object.fromEntries(entries) as Loaded };
}
const without = (grant: string) => {
  grants.clear();
  for (const g of ALL) if (g !== grant) grants.add(g);
};
const lines = (sections: Loaded) => (sections.action?.lines ?? []).map((l) => l.key);

beforeEach(() => {
  vi.clearAllMocks();
  without("");
  visible = "all";
  coversAll = true;
});

describe("overview data", () => {
  it("with every permission answers every section as plain JSON, without revenue", async () => {
    const { sections } = await load();
    expect(Object.keys(sections).sort()).toEqual(["action", "glance", "kitchen", "lanes", "menus", "queue", "route", "service"]);
    expect(JSON.parse(JSON.stringify(sections))).toEqual(sections);
    expect(JSON.stringify(sections)).not.toContain("999777");
    expect(lines(sections)).toEqual(["payment", "route", "menu", "missed", "renewal", "ticket"]);
    expect(getKitchenWeekDishes).toHaveBeenCalled();
  });

  it("without order:read has no order card, line or queue kind", async () => {
    without("order:read");
    const { sections } = await load();
    expect(sections.glance).toBeUndefined();
    expect(sections.kitchen).toBeUndefined();
    expect(getOverviewSeries).not.toHaveBeenCalled();
    expect(getKitchenWeek).not.toHaveBeenCalled();
    expect(lines(sections)).not.toContain("renewal");
    expect(getTodayQueue.mock.calls[0]![2]).toEqual(["payment", "ticket"]);
  });

  it("without finance:verify reads and sends no payment", async () => {
    without("finance:verify");
    const { sections } = await load({ type: "payment" });
    expect(listReviewPayments).not.toHaveBeenCalled();
    expect(lines(sections)).not.toContain("payment");
    expect(JSON.stringify(sections)).not.toContain("pay_1");
    expect(sections.queue!.pills.map((p) => p.kind)).not.toContain("payment");
    expect(sections.queue!.activeType).toBeNull();
    expect(getTodayQueue.mock.calls[0]![2]).not.toContain("payment");
  });

  it("without ticket:read has no ticket line, pill or queue kind", async () => {
    without("ticket:read");
    const { sections } = await load();
    expect(lines(sections)).not.toContain("ticket");
    expect(sections.queue!.pills.map((p) => p.kind)).not.toContain("ticket");
    expect(getTodayQueue.mock.calls[0]![2]).not.toContain("ticket");
  });

  it.each([
    ["without delivery:read", () => without("delivery:read")],
    ["with only some franchises", () => void (coversAll = false)],
  ])("%s runs no whole-kitchen query", async (_name, arrange) => {
    arrange();
    const { sections } = await load();
    for (const key of ["service", "route", "lanes"] as const) expect(sections[key]).toBeUndefined();
    expect(dayServiceSummary).not.toHaveBeenCalled();
    expect(getDriverLanes).not.toHaveBeenCalled();
    expect(nextRoutePushStatus).not.toHaveBeenCalled();
    expect(getKitchenWeekDishes).not.toHaveBeenCalled();
    expect(lines(sections)).not.toContain("route");
  });

  it("without menu:read reads no menu; without menu:write the card stays but cannot create", async () => {
    without("menu:read");
    expect((await load()).sections.menus).toBeUndefined();
    expect(listWeeks).not.toHaveBeenCalled();
    without("menu:write");
    expect((await load()).sections.menus!.canEdit).toBe(false);
  });

  it("a viewer with no franchise or no permission gets the notice and no section", async () => {
    visible = [];
    expect((await load()).out.state).toBe("no-franchise");
    visible = "all";
    grants.clear();
    expect((await load()).out.state).toBe("empty");
    for (const query of [getOverviewSeries, getTodayCounts, getTodayQueue, dayServiceSummary, listWeeks]) expect(query).not.toHaveBeenCalled();
  });

  it("an unknown filter or week falls back to the default view", async () => {
    const { sections } = await load({ type: "nonsense", week: "not-a-date" });
    expect(sections.queue!.activeType).toBeNull();
    expect(sections.kitchen!.monday).toBe(sections.kitchen!.thisMonday);
  });
});
