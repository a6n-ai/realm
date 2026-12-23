import { beforeEach, describe, expect, it, vi } from "vitest";

const visibleMock = vi.fn<() => Promise<"all" | string[]>>(async () => "all");
const syncDayMock = vi.fn(async (_db: unknown, date: string, _visible: "all" | string[]) => ({ date, sent: 2, removed: 1, refused: [] }));

const connectedMock = vi.fn(async () => undefined);

vi.mock("@/lib/caravan/connection", () => ({ assertCaravanConnected: () => connectedMock() }));
vi.mock("@/lib/web/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth/guards.d1", () => ({ requirePermission: async () => undefined, can: async () => true }));
vi.mock("@/lib/auth/visible-orgs.d1", () => ({ resolveSessionVisibleOrgIds: () => visibleMock() }));
vi.mock("@/lib/auth/session.d1", () => ({ getSession: async () => ({ user: { id: "usr_staff" } }) }));
vi.mock("@/db/d1/client", () => ({ db: {} }));
vi.mock("@/lib/caravan/sync.d1", () => ({
  syncDay: (...args: Parameters<typeof syncDayMock>) => syncDayMock(...args),
}));

const { sendToCaravanAction } = await import("../../app/(dashboard)/dashboard/dispatch/actions");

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

  it("refuses and sends nothing when Caravan is not connected", async () => {
    const { ValidationError } = await import("@foundry/commons");
    connectedMock.mockRejectedValueOnce(new ValidationError("Caravan is not connected. Add it in Settings > Integrations."));

    const result = await sendToCaravanAction("2026-01-01");

    expect(result).toMatchObject({ error: "Caravan is not connected. Add it in Settings > Integrations." });
    expect(syncDayMock).not.toHaveBeenCalled();
  });

  it("returns the SyncResult for a viewer who sees every client", async () => {
    const result = await sendToCaravanAction("2026-01-01");

    expect(result).toEqual({ ok: true, date: "2026-01-01", sent: 2, removed: 1, refused: [] });
    expect(syncDayMock).toHaveBeenCalledWith({}, "2026-01-01", "all");
  });

  it("hands a scoped viewer's clients to the sync, which then removes nothing", async () => {
    visibleMock.mockResolvedValue(["org_5"]);

    await sendToCaravanAction("2026-01-01");

    expect(syncDayMock).toHaveBeenCalledWith({}, "2026-01-01", ["org_5"]);
  });
});
