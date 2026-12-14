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
    importSuppressions: vi.fn(),
  };
  return client satisfies SuppressionClient;
};
const log = vi.fn(async () => {});

describe("marketing preference", () => {
  it("ignores other addresses that contain this one", async () => {
    expect(await marketingState(fake([block("bounce", null, "xa@b.co")]), "A@b.co")).toEqual({ on: true, locked: null });
  });

  it("never writes over a manual block on another stream", async () => {
    const client = fake([block("manual", "transactional")]);
    expect(await setMarketing(client, "a@b.co", false, log)).toEqual({ on: true, locked: "kitchen" });
    expect(client.suppress).not.toHaveBeenCalled();
  });

  it("turns off with a manual marketing block on the given address", async () => {
    const client = fake([]);
    expect(await setMarketing(client, "A@b.co", false, log)).toEqual({ on: false, locked: null });
    expect(client.suppress).toHaveBeenCalledWith({ email: "a@b.co", reason: "manual", stream: "marketing" });
  });

  it("turns on by lifting only the manual block", async () => {
    const client = fake([block("manual")]);
    expect(await setMarketing(client, "a@b.co", true, log)).toEqual({ on: true, locked: null });
    expect(client.removeSuppression).toHaveBeenCalledWith({ email: "a@b.co", reason: "manual" });
    expect(log).toHaveBeenLastCalledWith("marketing.on");
  });

  it("leaves a block staff added, and logs nothing", async () => {
    const client = fake([{ ...block("manual"), source: "admin" }]);
    const none = vi.fn(async () => {});
    expect(await setMarketing(client, "a@b.co", true, none)).toEqual({ on: false, locked: "kitchen" });
    expect(client.removeSuppression).not.toHaveBeenCalled();
    expect(none).not.toHaveBeenCalled();
  });

  it.each([
    [block("bounce", null), "bounce"],
    [block("unsubscribe"), "unsubscribe"],
    [block("complaint"), "complaint"],
    [block("manual", null), "kitchen"],
  ] as const)("never lifts %o", async (row, locked) => {
    const client = fake([block("manual"), row]);
    expect(await setMarketing(client, "a@b.co", true, log)).toEqual({ on: false, locked });
    expect(client.removeSuppression).not.toHaveBeenCalled();
    expect(client.suppress).not.toHaveBeenCalled();
  });
});
