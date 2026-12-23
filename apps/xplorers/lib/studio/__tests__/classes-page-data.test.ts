import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ role: "admin", classes: [] as unknown[], sessions: [] as unknown[] }));

vi.mock("@/lib/auth/session", () => ({ getSession: async () => ({ user: { id: "u1", role: state.role } }) }));
vi.mock("@/lib/services/app-settings.service", () => ({ getDefaultPrices: async () => ({ default: 10 }) }));
vi.mock("@/lib/services/studio-sessions.service", () => ({
  studioSessionsService: {
    timezone: async () => "Asia/Singapore",
    queryClasses: async () => ({ items: state.classes, total: state.classes.length }),
    querySessions: async () => ({ items: state.sessions, total: state.sessions.length }),
    read: async (id: string) => {
      const row = (state.classes as { publicId: string }[]).find((c) => c.publicId === id);
      if (!row) throw new Error("missing");
      return row;
    },
  },
}));

const { classesPageData, newClassPageData, editClassPageData } = await import("../classes.page-data");

const klass = {
  id: 9n,
  publicId: "stn_1",
  createdBy: "usr_secret",
  updatedBy: "usr_secret",
  title: "Robotics",
  category: "stem",
  summary: "Build",
  scheduleLine: "Sat 10am",
  capacity: 12,
  published: true,
  archived: false,
  sessionCount: 3,
  location: null,
  photos: [],
  included: null,
  groupSize: null,
  ageMin: 5,
  ageMax: null,
  ageWaiver: false,
  color: "blue",
  bookingType: "bookable",
  pricing: "single",
  prices: null,
  pattern: null,
  attendanceMode: "drop-in",
};

beforeEach(() => {
  state.role = "admin";
  state.classes = [klass];
  state.sessions = [];
});

describe("classes page data", () => {
  it("returns only what the classes table renders", async () => {
    const out = await classesPageData({});
    const json = JSON.stringify(out, (_k, v) => (typeof v === "bigint" ? "BIGINT" : v));
    expect(json).not.toContain("usr_secret");
    expect(json).not.toContain("BIGINT");
    expect(out.rows).toEqual([
      { publicId: "stn_1", title: "Robotics", category: "stem", timeLabel: "Sat 10am", capacity: 12, published: true, sessionCount: 3 },
    ]);
    expect(out).toMatchObject({ total: 1, page: 0, size: 25, sort: { column: "title", dir: "asc" } });
    expect(out.spec.length).toBeGreaterThan(0);
  });

  it("canWrite and canCreate follow studioSession:update and :create", async () => {
    expect(await classesPageData({})).toMatchObject({ canWrite: true, canCreate: true });
    state.role = "member";
    expect(await classesPageData({})).toMatchObject({ canWrite: false, canCreate: false });
  });

  it("new class page carries only the default prices", async () => {
    expect(await newClassPageData()).toEqual({ defaultPrices: { default: 10 } });
  });

  it("edit page: form values and session rows only, canWrite false for a member", async () => {
    state.role = "member";
    state.sessions = [
      { id: 1n, createdBy: "usr_secret", publicId: "occ_1", classPublicId: "stn_1", title: "Robotics", category: "stem", occursOn: "2026-12-12", startsAt: new Date("2026-12-12T02:00:00Z"), remaining: 4, capacity: 12, published: true },
    ];
    const out = await editClassPageData("stn_1", {});
    expect(out.canWrite).toBe(false);
    expect(out.canCreate).toBe(false);
    expect(out.title).toBe("Robotics");
    const json = JSON.stringify(out, (_k, v) => (typeof v === "bigint" ? "BIGINT" : v));
    expect(json).not.toContain("usr_secret");
    expect(json).not.toContain("BIGINT");
    expect(out.sessions.rows[0]).toEqual({
      publicId: "occ_1", classPublicId: "stn_1", title: "Robotics", category: "stem", occursOn: "2026-12-12", timeLabel: expect.any(String), remaining: 4, capacity: 12, published: true,
    });
  });

  it("edit page: unknown or archived class is not found", async () => {
    await expect(editClassPageData("stn_nope", {})).rejects.toMatchObject({ isNotFound: true });
    state.classes = [{ ...klass, archived: true }];
    await expect(editClassPageData("stn_1", {})).rejects.toMatchObject({ isNotFound: true });
  });
});
