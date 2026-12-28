import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configureBackground } from "@foundry/cloud/background";

vi.mock("@/db/d1/client", () => ({ db: {} }));
vi.mock("@/lib/whatsapp-service/config.d1", () => ({ serviceState: vi.fn() }));
vi.mock("@/lib/whatsapp-service/process.d1", () => ({ handleWhatsAppWebhook: vi.fn() }));

import { handleWhatsAppWebhook } from "@/lib/whatsapp-service/process.d1";
import { POST } from "../route";

const work = vi.mocked(handleWhatsAppWebhook);
const waitUntil = vi.fn<(task: Promise<unknown>) => void>();
const post = () => POST(new Request("https://x.test/api/webhooks/whatsapp", { method: "POST", body: "{}", headers: { "x-hub-signature-256": "sha256=00" } }));

beforeEach(() => configureBackground(waitUntil));
afterEach(() => {
  configureBackground(null);
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

describe("a webhook whose sender stops waiting", () => {
  it("is kept alive from the start, and runs once", async () => {
    let finish!: (r: { status: 200 }) => void;
    work.mockReturnValue(new Promise((r) => { finish = r; }));
    const answer = post();
    await vi.waitFor(() => expect(waitUntil).toHaveBeenCalledTimes(1));
    let kept = true;
    const task = waitUntil.mock.calls[0]![0].then(() => { kept = false; });
    await new Promise((r) => setTimeout(r, 20));
    expect(kept).toBe(true);
    finish({ status: 200 });
    expect((await answer).status).toBe(200);
    await task;
    expect(work.mock.calls).toEqual([["{}", "sha256=00"]]);
  });

  it("still answers 500 after a failure, so Meta retries", async () => {
    work.mockResolvedValue({ status: 500 });
    expect((await post()).status).toBe(500);
    expect(waitUntil).toHaveBeenCalledTimes(1);
  });

  it("an unexpected error reaches the response, not the log", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    work.mockRejectedValue(new Error("params: 16475550142"));
    await expect(post()).rejects.toThrow("params");
    await expect(waitUntil.mock.calls[0]![0]).resolves.toBeUndefined();
    expect(log).not.toHaveBeenCalled();
    expect(work).toHaveBeenCalledTimes(1);
  });
});
