import { beforeEach, describe, expect, it, vi } from "vitest";

const set = vi.fn();
vi.mock("@/lib/auth/guards", () => ({ requirePermission: async () => undefined }));
vi.mock("@/lib/deliveries/set-app-settings", () => ({ setAppSettings: (...a: unknown[]) => set(...a) }));
vi.mock("@/lib/catalog/load", () => ({ invalidateCatalogSnapshot: async () => undefined }));
vi.mock("@/lib/web/cache", () => ({ revalidatePath: vi.fn() }));

const { saveAppSettings } = await import("../actions");
const input = { timezone: "America/Toronto", currency: "CAD", defaultCountry: null, defaultMaxPauses: null, defaultMaxPauseDaysTotal: null, defaultMaxPauseStretchDays: null };

describe("saveAppSettings", () => {
  beforeEach(() => set.mockReset());

  it("saves a CAD store (TiffinGrab's currency) — it used to throw 'Unsupported currency'", async () => {
    expect(await saveAppSettings(input)).toEqual({ ok: true });
    expect(set).toHaveBeenCalledWith(expect.objectContaining({ currency: "CAD" }));
  });

  it("returns validation problems as a message instead of throwing (prod hides thrown messages as React #441)", async () => {
    expect(await saveAppSettings({ ...input, timezone: "" })).toMatchObject({ error: "Timezone is required" });
    expect(set).not.toHaveBeenCalled();
  });
});
