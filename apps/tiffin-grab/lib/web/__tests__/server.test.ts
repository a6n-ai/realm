import { beforeEach, describe, expect, it, vi } from "vitest";

const waitUntil = vi.fn();
vi.mock("@/lib/runtime/cloudflare-context", () => ({ getCloudflareContext: () => ({ env: {}, ctx: { waitUntil } }) }));

const { after } = await import("../server");

beforeEach(() => waitUntil.mockReset());

describe("next/server after()", () => {
  it("runs the task later and keeps the Worker alive for it", async () => {
    const task = vi.fn(async () => {});
    after(task);
    expect(task).not.toHaveBeenCalled();
    expect(waitUntil).toHaveBeenCalledOnce();
    await waitUntil.mock.calls[0]![0];
    expect(task).toHaveBeenCalledOnce();
  });
  it("logs a failing task instead of failing the response", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    after(async () => {
      throw new Error("boom");
    });
    await expect(waitUntil.mock.calls[0]![0]).resolves.toBeUndefined();
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});
