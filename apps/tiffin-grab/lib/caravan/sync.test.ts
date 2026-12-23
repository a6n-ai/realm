import { ValidationError } from "@foundry/commons";
import { afterEach, describe, expect, it } from "vitest";
import { setCaravanClientForTests } from "@/lib/caravan/client";
import { syncDay } from "@/lib/caravan/sync.d1";

describe("syncDay errors", () => {
  afterEach(() => setCaravanClientForTests(null));

  it.each([
    [401, "A valid API key is required", "Caravan no longer accepts the API key. Update it in Settings > Integrations."],
    [0, "Could not reach Caravan", "Could not reach Caravan"],
    [429, "Too many requests", "Too many requests"],
  ])("tells the operator what failed on %i", async (status, error, message) => {
    setCaravanClientForTests({ listDeliveries: async () => ({ ok: false, status, error }) } as never);
    const failure = await syncDay({} as never, "2026-12-07", "all").catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(ValidationError);
    expect((failure as Error).message).toBe(message);
  });
});
