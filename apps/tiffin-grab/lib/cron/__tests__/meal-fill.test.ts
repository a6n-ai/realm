import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));
const m = vi.hoisted(() => ({ runMealFill: vi.fn(), mealFillNextAt: vi.fn(), scheduleMealFillWake: vi.fn(async () => {}) }));
vi.mock("@/lib/menu/meal-fill.service", async (orig) => ({ ...(await orig<object>()), runMealFill: m.runMealFill, mealFillNextAt: m.mealFillNextAt }));
vi.mock("@/lib/runtime/workflow-wake", async (orig) => ({ ...(await orig<object>()), scheduleMealFillWake: m.scheduleMealFillWake }));

const { runCronJob } = await import("../run");

beforeEach(() => {
  m.runMealFill.mockReset();
  m.mealFillNextAt.mockReset().mockResolvedValue(123_000);
  m.scheduleMealFillWake.mockClear();
});

describe("meal-fill job", () => {
  it("books the next wake after a run", async () => {
    m.runMealFill.mockResolvedValue({ checked: 1, filled: 1, valid: 0, skipped: 0, unfixable: 0, failed: 0 });
    expect(await runCronJob("meal-fill", "manual")).toMatchObject({ ok: true });
    expect(m.scheduleMealFillWake).toHaveBeenCalledWith(123_000);
  });
  it("a throwing run still books the next wake", async () => {
    m.runMealFill.mockRejectedValue(new Error("db down"));
    expect(await runCronJob("meal-fill", "manual")).toMatchObject({ ok: false, error: "db down" });
    expect(m.scheduleMealFillWake).toHaveBeenCalledTimes(1);
  });
});
