import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", () => {
  const chain = { validator: (v: (raw: unknown) => unknown) => ({ handler: (fn: (a: { data: unknown }) => unknown) => ({ data: v, fn }) }), handler: (fn: unknown) => ({ fn }) };
  return { createServerFn: () => chain };
});
const calls: string[] = [];
vi.mock("../lib/guarded", () => ({
  guard: vi.fn(async (permission: Record<string, string[]>) => {
    calls.push(`guard ${Object.entries(permission).map(([k, v]) => `${k}:${v.join(",")}`).join(" ")}`);
  }),
}));
const data = (name: string) => vi.fn(async (..._args: unknown[]) => { calls.push(name); return { name }; });
const classesPageData = data("classesPageData");
const newClassPageData = data("newClassPageData");
const editClassPageData = data("editClassPageData");
vi.mock("@/lib/studio/classes.page-data", () => ({ classesPageData, newClassPageData, editClassPageData }));
const sessionsPageData = data("sessionsPageData");
const newSessionPageData = data("newSessionPageData");
const sessionDetailPageData = data("sessionDetailPageData");
vi.mock("@/lib/studio/sessions.page-data", () => ({ sessionsPageData, newSessionPageData, sessionDetailPageData }));

const classes = await import("../lib/classes.fns");
const sessions = await import("../lib/sessions.fns");
const run = (fn: unknown, input?: unknown) => (fn as { fn: (args: { data: unknown }) => Promise<unknown> }).fn({ data: input });

// The old pages asked for the permission first and read nothing before it passed.
const LOADERS = [
  ["loadClasses", classes.loadClasses, {}, ["studioSession:read"], classesPageData],
  ["loadNewClass", classes.loadNewClass, undefined, ["studioSession:create"], newClassPageData],
  ["loadEditClass", classes.loadEditClass, { id: "stn_1", search: {} }, ["studioSession:read"], editClassPageData],
  ["loadSessions", sessions.loadSessions, { view: "list" }, ["studioSession:read"], sessionsPageData],
  ["loadNewSession", sessions.loadNewSession, {}, ["studioSession:create"], newSessionPageData],
  ["loadSession", sessions.loadSession, "occ_1", ["studioSession:read"], sessionDetailPageData],
] as const;

beforeEach(() => {
  calls.length = 0;
  vi.clearAllMocks();
});

describe("studio loaders", () => {
  it.each(LOADERS)("%s asks for its permission first, then loads", async (name, fn, input, perms, load) => {
    await run(fn, input);
    expect(calls.slice(0, -1), name).toEqual(perms.map((p) => `guard ${p}`));
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("no page data runs when the guard throws", async () => {
    const { guard } = await import("../lib/guarded");
    vi.mocked(guard).mockRejectedValueOnce(new Error("Forbidden"));
    await expect(run(classes.loadClasses, {})).rejects.toThrow("Forbidden");
    expect(classesPageData).not.toHaveBeenCalled();
  });

  it("URL values are narrowed to known keys", () => {
    const v = (sessions.loadSessions as unknown as { data: (raw: unknown) => Record<string, unknown> }).data({ view: "list", q: "x", evil: "y", page: 3 });
    expect(v).toEqual({ view: "list", q: "x" });
  });
});
