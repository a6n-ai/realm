import { beforeEach, describe, expect, it, vi } from "vitest";

const queued = vi.hoisted(() => vi.fn(async (_row: unknown) => {}));
vi.mock("@/db/client", () => ({ db: { transaction: (fn: (tx: unknown) => unknown) => fn({ insert: () => ({ values: queued }) }) } }));
vi.mock("@/lib/notifications/outbox-signal", () => ({ signalOutbox: vi.fn(async () => {}) }));
vi.mock("@relay/engine", async (orig) => ({ ...(await orig<typeof import("@relay/engine")>()), handleUnsubscribe: vi.fn(async () => {}) }));

import { buildUnsubscribeUrl } from "@relay/engine";
import { unsubscribePageData } from "../unsubscribe.page-data";

const SECRET = "u".repeat(32);

describe("unsubscribePageData", () => {
  beforeEach(() => {
    vi.stubEnv("UNSUBSCRIBE_SECRET", SECRET);
    queued.mockClear();
  });

  it("writes nothing and names nobody for a missing or bad token", async () => {
    for (const params of [{}, { address: "ana@x.ca" }, { address: "ana@x.ca", token: "bad" }]) {
      expect(await unsubscribePageData(params)).toEqual({ applied: false, address: null });
    }
    expect(queued).not.toHaveBeenCalled();
  });

  it("applies a signed link and names its own address only", async () => {
    const signed = new URL(buildUnsubscribeUrl("http://x", SECRET, "ana@x.ca")).searchParams;
    expect(await unsubscribePageData({ address: "ana@x.ca", token: signed.get("token")! })).toEqual({ applied: true, address: "ana@x.ca" });
    expect(queued).toHaveBeenCalledTimes(1);
  });
});
