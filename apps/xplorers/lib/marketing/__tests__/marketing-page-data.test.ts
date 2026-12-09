import { beforeEach, describe, expect, it, vi } from "vitest";
import { isNotFound } from "@tanstack/react-router";

const state = vi.hoisted(() => ({
  signedIn: false,
  classes: [] as unknown[],
  groups: [] as unknown[],
  occurrences: [] as unknown[],
  prices: {} as Record<string, { weekday: number | null; weekend: number | null }>,
}));

vi.mock("@/lib/auth/session", () => ({ getSession: async () => (state.signedIn ? { user: { id: "u1" } } : null) }));
vi.mock("@/lib/sessions/public", () => ({
  loadPublicClasses: async () => state.classes,
  loadPublicSessionCards: async () => ({ cards: [], groups: state.groups, timeZone: "Asia/Singapore" }),
}));
vi.mock("@/lib/services/studio-sessions.service", () => ({
  studioSessionsService: { timezone: async () => "Asia/Singapore", listRange: async () => state.occurrences },
}));
vi.mock("@/lib/services/app-settings.service", () => ({
  getAppClock: async () => ({ timezone: "Asia/Singapore", currency: "SGD" }),
  getDefaultPrices: async () => state.prices,
}));

const { homePageData } = await import("../home.page-data");
const { whatsOnPageData } = await import("../whats-on.page-data");
const { classesPageData, classPageData, classSectionPageData } = await import("../classes.page-data");
const { marketingShellData } = await import("../shell.page-data");

const cls = (n: number, category = "kids") => ({ publicId: `c${n}`, title: `Class ${n}`, category, sessions: [] });
const group = (n: number) => ({ key: `g${n}`, tape: `Day ${n}`, rows: [] });
const occurrence = {
  publicId: "s1",
  classPublicId: "c1",
  title: "Clay",
  color: "pink",
  status: "published",
  startsAt: new Date("2026-12-12T02:00:00Z"),
  endsAt: new Date("2026-12-12T04:00:00Z"),
  remaining: 3,
  capacity: 12,
};

beforeEach(() => {
  state.signedIn = false;
  state.classes = [];
  state.groups = [];
  state.occurrences = [];
  state.prices = {};
});

describe("homePageData", () => {
  it("caps the class cards at six and the session days at two", async () => {
    state.classes = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => cls(n));
    state.groups = [1, 2, 3].map(group);
    const data = await homePageData({});
    expect(data.classes.map((c) => c.publicId)).toEqual(["c1", "c2", "c3", "c4", "c5", "c6"]);
    expect(data.groups.map((g) => g.key)).toEqual(["g1", "g2"]);
  });

  it("sends only what the calendar draws: no capacity, spots left or class id", async () => {
    state.occurrences = [occurrence];
    const { calendar } = await homePageData({});
    expect(calendar.sessions).toEqual([
      { publicId: "s1", title: "Clay", color: "pink", startsAt: "2026-12-12T02:00:00.000Z", endsAt: "2026-12-12T04:00:00.000Z", cancelled: false },
    ]);
  });

  it("points calendar clicks and Book buttons at login when signed out, at booking when signed in", async () => {
    expect((await homePageData({})).calendar.target).toBe("login");
    expect((await homePageData({})).signedIn).toBe(false);
    state.signedIn = true;
    expect((await homePageData({})).calendar.target).toBe("book");
    expect((await homePageData({})).signedIn).toBe(true);
  });

  it("reads the view and the day off the URL, and falls back on junk", async () => {
    const ok = await homePageData({ view: "month", date: "2026-12-20" });
    expect(ok.calendar).toMatchObject({ defaultView: "month", defaultDate: "2026-12-20" });
    const junk = await homePageData({ view: "year", date: "tomorrow", from: "x", to: "y" });
    expect(junk.calendar.defaultView).toBe("week");
    expect(junk.calendar.defaultDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("turns the price settings into table rows and drops the rest", async () => {
    state.prices = { "len:60": { weekday: 40, weekend: 50 }, "len:30": { weekday: 25, weekend: null }, other: { weekday: 1, weekend: 1 } };
    const { prices } = await homePageData({});
    expect(prices).toEqual([
      ["30 minutes", "S$25", "-"],
      ["1 hour", "S$40", "S$50"],
    ]);
  });
});

describe("whatsOnPageData", () => {
  it("returns every published day, not just two", async () => {
    state.groups = [1, 2, 3].map(group);
    expect((await whatsOnPageData({})).groups).toHaveLength(3);
  });
});

describe("classesPageData", () => {
  it("lists the public classes", async () => {
    state.classes = [cls(1), cls(2)];
    expect((await classesPageData()).classes).toHaveLength(2);
  });
});

describe("classPageData", () => {
  it("finds a class by its public id", async () => {
    state.classes = [cls(1), cls(2)];
    expect((await classPageData("c2")).item.title).toBe("Class 2");
  });

  it("throws notFound for an unknown id", async () => {
    state.classes = [cls(1)];
    const err = await classPageData("nope").catch((e: unknown) => e);
    expect(isNotFound(err)).toBe(true);
  });
});

describe("classSectionPageData", () => {
  it("keeps only the categories the page asks for", async () => {
    state.classes = [cls(1, "kids"), cls(2, "adults"), cls(3, "private")];
    expect((await classSectionPageData("kids")).classes.map((c) => c.publicId)).toEqual(["c1"]);
    expect((await classSectionPageData("families")).classes.map((c) => c.publicId)).toEqual(["c2", "c3"]);
  });
});

describe("marketingShellData", () => {
  it("gives the layout the timezone and at most seven footer links, nothing else of a class", async () => {
    state.classes = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => cls(n));
    const data = await marketingShellData();
    expect(data.timezone).toBe("Asia/Singapore");
    expect(data.footerClasses).toHaveLength(7);
    expect(data.footerClasses[0]).toEqual({ publicId: "c1", title: "Class 1" });
  });
});
