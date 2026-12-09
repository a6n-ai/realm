import { beforeEach, describe, expect, it, vi } from "vitest";

const setProvinceTaxes = vi.fn();
vi.mock("@/lib/auth/guards", () => ({ requirePermission: vi.fn() }));
vi.mock("@/lib/tax/province-taxes", () => ({ setProvinceTaxes }));
vi.mock("@/lib/web/cache", () => ({ revalidatePath: vi.fn() }));

const { setProvinceTaxesAction } = await import("./actions");

beforeEach(() => setProvinceTaxes.mockReset());

// The form sends only the provinces that differ from the defaults.
describe("setProvinceTaxesAction", () => {
  it.each([{}, { ON: [{ name: "HST", ratePct: 12 }] }])("saves a partial set of provinces: %j", async (input) => {
    expect(await setProvinceTaxesAction(input)).toEqual({ ok: true });
    expect(setProvinceTaxes).toHaveBeenCalledWith(input);
  });
  it("refuses a code that is not a province", async () => {
    expect(await setProvinceTaxesAction({ ZZ: [] })).toHaveProperty("error");
    expect(setProvinceTaxes).not.toHaveBeenCalled();
  });
});
