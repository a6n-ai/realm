import { describe, expect, it, vi } from "vitest";
import { ValidationError } from "@foundry/commons";

vi.mock("@/lib/auth/guards", () => ({ requirePermission: vi.fn() }));
vi.mock("@/lib/web/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/catalog/load", () => ({ invalidateCatalogSnapshot: vi.fn() }));

const release = vi.fn();
const markReady = vi.fn();
const impact = vi.fn();
vi.mock("@/lib/menu/menu.service", () => ({
  menuService: {
    release: (...args: unknown[]) => release(...args),
    markReady: (...args: unknown[]) => markReady(...args),
    upsertWeek: vi.fn(),
    saveWeek: vi.fn(),
    amendImpact: (...args: unknown[]) => impact(...args),
    releaseProblems: vi.fn(),
    backToDraft: vi.fn(),
    copyWeek: vi.fn(),
  },
}));
vi.mock("@/lib/menu/dishes.service", () => ({
  dishesService: { create: vi.fn() },
}));

vi.mock("@/lib/landing/revalidate-site", () => ({ revalidatePublicSite: vi.fn() }));
const sendReminder = vi.fn();
vi.mock("@/lib/notifications/menu-reminder", () => ({
  sendMenuReminderForWeek: (...args: unknown[]) => sendReminder(...args),
}));

import { amendImpact, releaseWeek, markReady as markReadyAction, upsertWeek } from "../actions";

// Thrown errors are redacted to "Minified React error #441" in production, so
// expected validation failures must come back as { error } the builder can show.
describe("menu actions", () => {
  it("amendImpact reports the meals a change would touch", async () => {
    impact.mockResolvedValueOnce({ resetPicks: 2, affectedOrders: 1, days: [], brokenIds: [1n], meals: 4, deliveryDates: ["2026-10-04"], pastCutoff: 1 });
    const res = await amendImpact({ menuWeekId: "mw_test", items: [] });
    expect(JSON.stringify(res)).toContain('"meals":4,"deliveryDates":["2026-10-04"],"pastCutoff":1');
  });

  it("releaseWeek returns { error } when the week is already released", async () => {
    release.mockRejectedValueOnce(new ValidationError("This menu is already released"));
    const res = await releaseWeek("mw_test");
    expect(res).toMatchObject({ error: "This menu is already released" });
  });

  it("a failed release email still reports the release as done", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    sendReminder.mockRejectedValueOnce(new ValidationError("Mail is down"));
    const res = await releaseWeek("mw_test", { email: true });
    expect(res).not.toHaveProperty("error");
    expect(res).toMatchObject({ emailError: expect.any(String) });
    spy.mockRestore();
  });

  it("markReady returns { error } when the week is not a draft", async () => {
    markReady.mockRejectedValueOnce(new ValidationError("Only a draft can be marked ready"));
    const res = await markReadyAction("mw_test");
    expect(res).toMatchObject({ error: "Only a draft can be marked ready" });
  });

  it("returns session expired error when requirePermission throws AuthError", async () => {
    const { requirePermission } = await import("@/lib/auth/guards");
    const { AuthError } = await import("@foundry/commons");
    vi.mocked(requirePermission).mockRejectedValueOnce(new AuthError());
    const res = await releaseWeek("mw_test");
    expect(requirePermission).toHaveBeenCalledWith({ menu: ["publish"] });
    expect(res).toMatchObject({ error: "Session expired. Please log in again." });
  });

  it("returns safe friendly error when unexpected failure occurs", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    release.mockRejectedValueOnce(new Error("Unexpected DB connection lost"));
    const res = await releaseWeek("mw_test");
    expect(res).toMatchObject({ error: "Unable to complete request. Please try again." });
    spy.mockRestore();
  });

  it("upsertWeek hands the food category to the service, which validates it", async () => {
    const { menuService } = await import("@/lib/menu/menu.service");
    vi.mocked(menuService.upsertWeek).mockRejectedValueOnce(new ValidationError("Pick an active food category"));
    const res = await upsertWeek({ weekStart: "2026-11-23", foodCategory: "bogus" });
    expect(res).toMatchObject({ error: "Pick an active food category" });
    expect(menuService.upsertWeek).toHaveBeenCalledWith({ weekStart: "2026-11-23", foodCategory: "bogus" });
  });
});
