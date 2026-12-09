import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/web/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/guards", () => ({ requirePermission: vi.fn() }));
const setAppSettings = vi.fn();
vi.mock("@/lib/deliveries/set-app-settings", () => ({ setAppSettings }));
const invalidateCatalogSnapshot = vi.fn();
vi.mock("@/lib/catalog/load", () => ({ invalidateCatalogSnapshot }));

const { saveTiffinsPerWeek } = await import("./actions");

describe("saveTiffinsPerWeek", () => {
  it.each([[0, 3], [1, 8], [4, 3], [1.5, 3]])("rejects %s..%s", async (a, b) => {
    await expect(saveTiffinsPerWeek({ minTiffinsPerWeek: a, maxTiffinsPerWeek: b })).resolves.toHaveProperty("error");
    expect(setAppSettings).not.toHaveBeenCalled();
  });
  it("saves valid range", async () => {
    await saveTiffinsPerWeek({ minTiffinsPerWeek: 2, maxTiffinsPerWeek: 7 });
    expect(setAppSettings).toHaveBeenCalledWith({ minTiffinsPerWeek: 2, maxTiffinsPerWeek: 7 });
    // The public wizard reads these limits from the cached catalog snapshot.
    expect(invalidateCatalogSnapshot).toHaveBeenCalled();
  });
});
