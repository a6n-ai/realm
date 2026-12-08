import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("cloudflare:workers", () => ({
  WorkerEntrypoint: class { env: unknown; constructor(_c: unknown, env: unknown) { this.env = env; } },
  WorkflowEntrypoint: class {},
  DurableObject: class { ctx: unknown; env: unknown; constructor(c: unknown, e: unknown) { this.ctx = c; this.env = e; } },
}));
const bootOnce = vi.fn();
vi.mock("./bootstrap.js", () => ({ bootOnce: (...args: unknown[]) => bootOnce(...args) }));

const { beforeApp, queue, OptimoPoller, RelayAudience } = await import("./app-worker.js");
const { DOQueueHandler } = await import("./do-queue-stub.js");

// The classes come from JavaScript modules that extend Cloudflare's, so their constructors are not typed here.
const make = <T>(C: unknown, ...args: unknown[]) => new (C as new (...a: unknown[]) => T)(...args);
const ask = (path: string) => new Request(`https://tiffingrab.ca${path}`);
const ctx = { waitUntil: vi.fn() };
const env = (extra: Record<string, unknown> = {}) => ({ CAMPAIGN_WAKE: {}, CRON_SECRET: "s3cret", WORKER_SELF_REFERENCE: { fetch: vi.fn() }, ...extra });

beforeEach(() => bootOnce.mockClear());

describe("beforeApp", () => {
  it("refuses a scanner's path before anything starts", () => {
    expect(beforeApp(ask("/wp-login.php"), env(), ctx)?.status).toBe(404);
    expect(bootOnce).not.toHaveBeenCalled();
  });

  it("starts the wake chains on a page and leaves the answer to the app", () => {
    expect(beforeApp(ask("/menu"), env(), ctx)).toBeUndefined();
    expect(bootOnce).toHaveBeenCalledTimes(1);
  });

  it("does not start them for a static file, on a Worker that has no workflows, or on a preview version", () => {
    expect(beforeApp(ask("/menu"), env({ PREVIEW_VERSION: "1" }), ctx)).toBeUndefined();
    expect(beforeApp(ask("/assets/app.js"), env(), ctx)).toBeUndefined();
    expect(beforeApp(ask("/menu"), env({ CAMPAIGN_WAKE: undefined }), ctx)).toBeUndefined();
    expect(bootOnce).not.toHaveBeenCalled();
  });
});

describe("queue", () => {
  it("ticks the notifications over the service binding, with the cron bearer", async () => {
    const e = env();
    e.WORKER_SELF_REFERENCE.fetch.mockResolvedValue(new Response(JSON.stringify({ retryAfterMs: null })));
    const message = { ack: vi.fn(), retry: vi.fn() };
    await queue({ messages: [message] }, e);
    const [url, init] = e.WORKER_SELF_REFERENCE.fetch.mock.calls[0]!;
    expect([url, init.method, init.headers.authorization]).toEqual(["https://internal/api/cron/notifications?mode=tick", "POST", "Bearer s3cret"]);
    expect(message.ack).toHaveBeenCalled();
  });

  it("retries the messages when the tick fails", async () => {
    const e = env();
    vi.spyOn(console, "error").mockImplementation(() => {});
    e.WORKER_SELF_REFERENCE.fetch.mockResolvedValue(new Response("no", { status: 500 }));
    const message = { ack: vi.fn(), retry: vi.fn() };
    await queue({ messages: [message] }, e);
    expect(message.retry).toHaveBeenCalled();
  });
});

describe("RelayAudience", () => {
  it("passes Relay's request to the app and returns its answer", async () => {
    const e = env();
    e.WORKER_SELF_REFERENCE.fetch.mockResolvedValue(Response.json({ members: [1] }));
    const answer = await make<{ resolveAudience(r: unknown): Promise<unknown> }>(RelayAudience, {}, e).resolveAudience({ list: "x" });
    const [url, init] = e.WORKER_SELF_REFERENCE.fetch.mock.calls[0]!;
    expect([url, init.headers.authorization, init.body, answer]).toEqual(["https://internal/api/relay/audience", "Bearer s3cret", '{"list":"x"}', { members: [1] }]);
  });

  it("fails when the app does", async () => {
    const e = env();
    e.WORKER_SELF_REFERENCE.fetch.mockResolvedValue(new Response("no", { status: 503 }));
    await expect(make<{ resolveAudience(r: unknown): Promise<unknown> }>(RelayAudience, {}, e).resolveAudience({})).rejects.toThrow("audience unavailable 503");
  });
});

describe("OptimoPoller", () => {
  const storage = (alarm: number | null) => ({ getAlarm: vi.fn(async () => alarm), setAlarm: vi.fn(async () => {}) });

  it("arms an alarm only when none is set", async () => {
    const set = storage(null);
    await make<{ arm(): Promise<void> }>(OptimoPoller, { storage: set }, env()).arm();
    const armed = storage(123);
    await make<{ arm(): Promise<void> }>(OptimoPoller, { storage: armed }, env()).arm();
    expect([set.setAlarm.mock.calls.length, armed.setAlarm.mock.calls.length]).toEqual([1, 0]);
  });

  it("re-arms before it polls, and stops when the variable is off", async () => {
    const e = env({ OPTIMO_EVENTS: "on" });
    e.WORKER_SELF_REFERENCE.fetch.mockResolvedValue(new Response(null));
    const on = storage(null);
    await make<{ alarm(): Promise<void> }>(OptimoPoller, { storage: on }, e).alarm();
    expect(on.setAlarm).toHaveBeenCalled();
    expect(e.WORKER_SELF_REFERENCE.fetch.mock.calls[0]![0]).toBe("https://internal/api/cron/optimo-events");
    const off = storage(null);
    await make<{ alarm(): Promise<void> }>(OptimoPoller, { storage: off }, env({ OPTIMO_EVENTS: "off" })).alarm();
    expect(off.setAlarm).not.toHaveBeenCalled();
  });
});

describe("DOQueueHandler stub", () => {
  it("keeps the class the migration created, and does nothing", async () => {
    expect((await make<{ fetch(): Response }>(DOQueueHandler, {}, {}).fetch()).status).toBe(404);
  });
});
