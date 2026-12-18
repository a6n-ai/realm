import { beforeEach, describe, expect, it, vi } from "vitest";

const visibleMock = vi.fn<() => Promise<"all" | number[]>>(async () => "all");
const syncDayMock = vi.fn(async (date: string, _now?: number, _only?: string[]) => ({ date, sent: 2, removed: 1, refused: [] }));

vi.mock("@/lib/web/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth/guards", () => ({ requirePermission: async () => undefined }));
vi.mock("@/lib/services/session-service", () => ({ currentUserId: async () => 7n }));
vi.mock("@/lib/auth/visible-orgs", () => ({ resolveSessionVisibleOrgIds: () => visibleMock() }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => ({ user: { id: "usr_staff" } }) }));
vi.mock("@/lib/optimoroute/config", () => ({ assertOptimoInstalled: async () => Promise.reject(new Error("must not be called")) }));
vi.mock("@/lib/optimoroute/push", () => ({}));
vi.mock("@/lib/optimoroute/pull", () => ({}));
vi.mock("@/lib/optimoroute/completions", () => ({}));
vi.mock("@/lib/caravan/sync", () => ({
  syncDay: (...args: Parameters<typeof syncDayMock>) => syncDayMock(...args),
}));
const dbRows = vi.fn(async () => [{ publicId: "dlv_a" }, { publicId: "dlv_b" }]);
vi.mock("@/db/client", () => ({
  db: { select: () => ({ from: () => ({ innerJoin: () => ({ where: () => dbRows() }) }) }) },
}));

const { sendToCaravanAction } = await import("../actions");

describe("sendToCaravanAction", () => {
  beforeEach(() => {
    syncDayMock.mockClear();
    visibleMock.mockResolvedValue("all");
  });

  it("rejects a non-ISO date without syncing", async () => {
    const result = await sendToCaravanAction("tomorrow");

    expect(result).toMatchObject({ error: expect.any(String) });
    expect(syncDayMock).not.toHaveBeenCalled();
  });

  it("returns the SyncResult and sends everything for a viewer who sees every client", async () => {
    const result = await sendToCaravanAction("2026-01-01");

    expect(result).toEqual({ ok: true, date: "2026-01-01", sent: 2, removed: 1, refused: [] });
    expect(syncDayMock).toHaveBeenCalledWith("2026-01-01", undefined, undefined);
  });

  it("limits the send to the viewer's own deliveries", async () => {
    visibleMock.mockResolvedValue([5]);

    await sendToCaravanAction("2026-01-01");

    expect(syncDayMock).toHaveBeenCalledWith("2026-01-01", undefined, ["dlv_a", "dlv_b"]);
  });
});
