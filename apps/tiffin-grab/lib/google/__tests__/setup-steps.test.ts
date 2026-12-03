import { describe, expect, it } from "vitest";
import { setupSteps, type SetupState } from "../merchant/setup-steps";

const state = (patch: Partial<SetupState> = {}): SetupState => ({ googleReady: true, connected: true, photos: { have: 20, total: 20 }, businessSent: 4, listingsSynced: true, ...patch });

describe("setupSteps", () => {
  it("points at the first thing not done, in order", () => {
    expect(setupSteps(state({ googleReady: false, connected: false })).next.id).toBe("google");
    expect(setupSteps(state({ connected: false })).next.id).toBe("account");
    expect(setupSteps(state({ photos: { have: 3, total: 20 } })).next.id).toBe("photos");
    expect(setupSteps(state({ businessSent: 2 })).next.id).toBe("business");
    expect(setupSteps(state({ listingsSynced: false })).next.id).toBe("sync");
  });

  it("ends on asking Google to review, which only the owner can do in Merchant Center", () => {
    const done = setupSteps(state());
    expect(done.next.id).toBe("review");
    expect(done.next.href).toBe("https://merchants.google.com/");
    expect(done.completed).toBe(5);
  });

  it("says how far each counted step is", () => {
    const steps = setupSteps(state({ photos: { have: 3, total: 20 }, businessSent: 2 })).steps;
    expect(steps.find((s) => s.id === "photos")?.detail).toBe("3 of 20");
    expect(steps.find((s) => s.id === "business")?.detail).toBe("2 of 4");
  });

  it("does not call photos done when there are no listings to photograph", () => {
    expect(setupSteps(state({ photos: { have: 0, total: 0 } })).steps.find((s) => s.id === "photos")?.done).toBe(false);
  });
});
