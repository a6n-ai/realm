import { describe, expect, it, vi } from "vitest";
import type { Block, SuppressionClient } from "../../../notify/suppressions";
import { marketingState, setMarketing } from "../marketing";

const block = (reason: Block["reason"], stream: string | null = "marketing", email = "a@b.co"): Block => ({ email, reason, stream, source: null, campaignName: null, createdAt: 0 });
const fake = (rows: Block[]) => {
  const client = {
    listSuppressions: vi.fn(async () => ({ rows, total: rows.length })),
    suppressionSummary: vi.fn(),
    removeSuppression: vi.fn(async () => ({ removed: true as const })),
    suppress: vi.fn(async () => ({ created: true })),
  };
  return client satisfies SuppressionClient;
};
/** The customer switched off at `at`; null when they never did. Blocks below are dated 0. */
const own = (at: number | null = 1) => ({ at, record: vi.fn(async () => {}) });

describe("marketing preference", () => {
  it("ignores other addresses that contain this one", async () => {
    expect(await marketingState(fake([block("bounce", null, "xa@b.co")]), "A@b.co", null)).toEqual({ on: true, locked: null });
  });

  it("never writes over a manual block on another stream", async () => {
    const client = fake([block("manual", "transactional")]);
    expect(await setMarketing(client, "a@b.co", false, own())).toEqual({ on: true, locked: "kitchen" });
    expect(client.suppress).not.toHaveBeenCalled();
  });

  it("turns off with a manual marketing block on the given address", async () => {
    const client = fake([]);
    const log = own(null);
    expect(await setMarketing(client, "A@b.co", false, log)).toEqual({ on: false, locked: null });
    expect(log.record).toHaveBeenCalled();
    expect(client.suppress).toHaveBeenCalledWith({ email: "a@b.co", reason: "manual", stream: "marketing" });
  });

  it("turns on by lifting only the manual block", async () => {
    const client = fake([block("manual")]);
    expect(await setMarketing(client, "a@b.co", true, own())).toEqual({ on: true, locked: null });
    expect(client.removeSuppression).toHaveBeenCalledWith({ email: "a@b.co", reason: "manual" });
  });

  it("leaves a block the customer did not set, or one added after their own", async () => {
    for (const [offAt, createdAt] of [[null, 0], [1, 10_000_000]] as const) {
      const client = fake([{ ...block("manual"), createdAt }]);
      const log = own(offAt);
      expect(await setMarketing(client, "a@b.co", true, log)).toEqual({ on: false, locked: "kitchen" });
      expect(client.removeSuppression).not.toHaveBeenCalled();
      expect(log.record).not.toHaveBeenCalled();
    }
  });

  it.each([
    [block("bounce", null), "bounce"],
    [block("unsubscribe"), "unsubscribe"],
    [block("complaint"), "complaint"],
    [block("manual", null), "kitchen"],
  ] as const)("never lifts %o", async (row, locked) => {
    const client = fake([block("manual"), row]);
    expect(await setMarketing(client, "a@b.co", true, own())).toEqual({ on: false, locked });
    expect(client.removeSuppression).not.toHaveBeenCalled();
    expect(client.suppress).not.toHaveBeenCalled();
  });
});
