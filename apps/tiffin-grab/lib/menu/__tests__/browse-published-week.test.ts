import { afterEach, describe, expect, it, vi } from "vitest";
import { comingWeekStartIso, thisWeekStartIso } from "../../deliveries/schedule/delivery-dates";

vi.mock("@/lib/menu/menu.service", () => ({
  menuService: { getPublishedWeek: vi.fn() },
}));

const { menuService } = await import("@/lib/menu/menu.service");
const { browsePublishedWeek } = await import("../browse-published-week");

const TZ = "America/Toronto";
const NOW = Date.parse("2026-09-20T16:00:00Z"); // Sunday — this week is 14–20, coming is 21–27
const poster = (weekStart: string) => ({ weekStart, ordering: "days" as const, items: [], slots: [], theme: { accent: "#f60", titlePrefix: "Tiffin" } });

afterEach(() => {
  vi.mocked(menuService.getPublishedWeek).mockReset();
});

describe("browsePublishedWeek", () => {
  it("shows this week when it is released", async () => {
    const thisMonday = thisWeekStartIso(NOW, TZ);
    vi.mocked(menuService.getPublishedWeek).mockImplementation(async (_planType: string, weekStart?: string) =>
      weekStart === thisMonday ? poster(thisMonday) : null,
    );
    const result = await browsePublishedWeek(NOW, TZ);
    expect(result.scope).toBe("this");
    expect(result.week?.weekStart).toBe(thisMonday);
    expect(result.scopes).toEqual(["this"]);
  });

  it("offers next week when both are released, and opens it on request", async () => {
    vi.mocked(menuService.getPublishedWeek).mockImplementation(async (_planType: string, weekStart?: string) => poster(weekStart!));
    const first = await browsePublishedWeek(NOW, TZ);
    expect(first.scope).toBe("this");
    expect(first.scopes).toEqual(["this", "next"]);
    const next = await browsePublishedWeek(NOW, TZ, "next");
    expect(next.scope).toBe("next");
    expect(next.week?.weekStart).toBe(comingWeekStartIso(NOW, TZ));
  });

  it("stays on this week when next is asked for but unreleased", async () => {
    const thisMonday = thisWeekStartIso(NOW, TZ);
    vi.mocked(menuService.getPublishedWeek).mockImplementation(async (_planType: string, weekStart?: string) =>
      weekStart === thisMonday ? poster(thisMonday) : null,
    );
    expect((await browsePublishedWeek(NOW, TZ, "next")).scope).toBe("this");
  });

  it("shows the coming released week when this week is unpublished", async () => {
    const comingMonday = comingWeekStartIso(NOW, TZ);
    expect(comingMonday).toBe("2026-09-21");
    vi.mocked(menuService.getPublishedWeek).mockImplementation(async (_planType: string, weekStart?: string) =>
      weekStart === comingMonday ? poster(comingMonday) : null,
    );
    const result = await browsePublishedWeek(NOW, TZ);
    expect(result.scope).toBe("next");
    expect(result.week?.weekStart).toBe("2026-09-21");
  });

  it("does not fall back to a past week", async () => {
    vi.mocked(menuService.getPublishedWeek).mockResolvedValue(null);
    await expect(browsePublishedWeek(NOW, TZ)).resolves.toEqual({ week: null, scope: null, scopes: [] });
  });
});
