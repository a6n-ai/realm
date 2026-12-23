/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createWake, nextDailyAt, wakeId } from "./wake.js";
import { bootOnce, resetBootForTest } from "./bootstrap.js";

vi.mock("cloudflare:workers", () => ({ WorkflowEntrypoint: class { env: unknown; constructor(_c: unknown, env: unknown) { this.env = env; } } }));

afterEach(() => vi.restoreAllMocks());

describe("createWake", () => {
  it("creates an instance with a minute-rounded id", async () => {
    const create = vi.fn();
    await createWake({ create }, "wake", 120_001);
    expect(wakeId("wake", 120_001)).toBe("wake-180000");
    expect(create).toHaveBeenCalledWith({ id: "wake-180000", params: { at: 120_001 } });
  });
  it("swallows a duplicate id silently", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await createWake({ create: async () => { throw new Error("instance.already_exists"); } }, "site", 1);
    expect(err).not.toHaveBeenCalled();
  });
  it("logs other errors without throwing", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await createWake({ create: async () => { throw new Error("boom"); } }, "site", 1);
    expect(err).toHaveBeenCalled();
  });
});

describe("nextDailyAt", () => {
  it("is the next hour of the day in UTC, never the current instant", () => {
    const t = (iso: string) => new Date(iso).getTime();
    expect(nextDailyAt(2, t("2026-12-21T18:00:00Z"))).toBe(t("2026-12-22T02:00:00Z"));
    expect(nextDailyAt(13, t("2026-12-21T18:00:00Z"))).toBe(t("2026-12-22T13:00:00Z"));
    expect(nextDailyAt(13, t("2026-12-21T05:30:00Z"))).toBe(t("2026-12-21T13:00:00Z"));
    expect(nextDailyAt(2, t("2026-12-22T02:00:00Z"))).toBe(t("2026-12-23T02:00:00Z"));
  });
});

describe("daily workflows", () => {
  const go = async (cls: string, binding: string, status: number) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const mod = (await import("./workflows.js")) as any;
    const create = vi.fn();
    const fetch = vi.fn(async () => new Response("{}", { status }));
    const env = { WORKER_SELF_REFERENCE: { fetch }, CRON_SECRET: "s", [binding]: { create } };
    const step = { sleepUntil: vi.fn(), do: (_n: string, ...rest: any[]) => rest.at(-1)() };
    const at = new Date("2026-12-22T02:00:00Z").getTime();
    await new mod[cls]({}, env).run({ payload: { at } }, step);
    return { create, fetch, at };
  };

  it("CompletePlansWake pulls completions, then closes plans, and books the same hour the next day", async () => {
    const { create, fetch } = await go("CompletePlansWake", "COMPLETE_PLANS_WAKE", 200);
    expect(fetch.mock.calls.map((c) => (c as unknown[])[0])).toEqual(["https://internal/api/cron/pull-completions", "https://internal/api/cron/complete-plans"]);
    expect(create).toHaveBeenCalledWith({ id: wakeId("plans", new Date("2026-12-23T02:00:00Z").getTime()), params: { at: new Date("2026-12-23T02:00:00Z").getTime() } });
  });

  it("a failing completion pull does not stop the plans closing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const mod = (await import("./workflows.js")) as any;
    const create = vi.fn();
    const fetch = vi.fn(async (url: string) => new Response("x", { status: url.endsWith("pull-completions") ? 500 : 200 }));
    const env = { WORKER_SELF_REFERENCE: { fetch }, CRON_SECRET: "s", COMPLETE_PLANS_WAKE: { create } };
    const step = { sleepUntil: vi.fn(), do: (_n: string, ...rest: any[]) => rest.at(-1)() };
    await new mod.CompletePlansWake({}, env).run({ payload: { at: new Date("2026-12-22T02:00:00Z").getTime() } }, step);
    expect(fetch.mock.calls.map((c) => (c as unknown[])[0]).at(-1)).toBe("https://internal/api/cron/complete-plans");
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("RenewalRemindersWake books tomorrow even when the route keeps failing", async () => {
    const { create } = await go("RenewalRemindersWake", "RENEWAL_REMINDERS_WAKE", 500);
    expect(create).toHaveBeenCalledTimes(1);
    expect((create.mock.calls[0] as any[])[0].params.at).toBe(new Date("2026-12-22T13:00:00Z").getTime());
  });
});

describe("workflows", () => {
  const run = async (cls: "CampaignWake" | "SiteRefreshWake" | "MealFillWake" | "CompletePlansWake" | "RenewalRemindersWake", at: number) => {
    const mod = (await import("./workflows.js")) as any;
    const fetch = vi.fn(async () => new Response("{}"));
    const steps: string[] = [];
    const step = {
      sleepUntil: vi.fn(async (n: string) => void steps.push(n)),
      do: vi.fn(async (n: string, _o: unknown, fn: () => Promise<void>) => (steps.push(n), fn())),
    };
    const w = new mod[cls]({}, { WORKER_SELF_REFERENCE: { fetch }, CRON_SECRET: "s" });
    await w.run({ payload: { at } }, step);
    return { fetch, step, steps };
  };

  it("CampaignWake sleeps until `at` then calls the tick", async () => {
    const at = Date.now() + 60_000;
    const { fetch, step, steps } = await run("CampaignWake", at);
    expect(step.sleepUntil).toHaveBeenCalledWith("wait", new Date(at));
    expect(steps).toEqual(["wait", "run"]);
    expect(fetch).toHaveBeenCalledWith("https://internal/api/cron/notifications?mode=tick&wake=1", expect.objectContaining({ headers: { authorization: "Bearer s" } }));
  });

  it("SiteRefreshWake sleeps then calls the route", async () => {
    const { fetch, step } = await run("SiteRefreshWake", 1);
    expect(step.sleepUntil).toHaveBeenCalled();
    expect((fetch.mock.calls[0] as unknown[])[0]).toBe("https://internal/api/cron/public-site");
  });

  it("MealFillWake sleeps then calls the meal-fill route", async () => {
    const { fetch, step } = await run("MealFillWake", 1);
    expect(step.sleepUntil).toHaveBeenCalled();
    expect((fetch.mock.calls[0] as unknown[])[0]).toBe("https://internal/api/cron/meal-fill");
  });
  it.each([
    ["CampaignWake", "CAMPAIGN_WAKE"],
    ["SiteRefreshWake", "SITE_REFRESH_WAKE"],
    ["MealFillWake", "MEAL_FILL_WAKE"],
  ])("%s books a 15 min fallback wake when the route still fails after retries", async (cls, binding) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const mod = (await import("./workflows.js")) as any;
    const create = vi.fn();
    const env = { WORKER_SELF_REFERENCE: { fetch: async () => new Response("x", { status: 500 }) }, CRON_SECRET: "s", [binding]: { create } };
    const step = { sleepUntil: vi.fn(), do: (_n: string, ...rest: any[]) => rest.at(-1)() };
    const before = Date.now();
    await new mod[cls]({}, env).run({ payload: { at: 1 } }, step);
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0].params.at).toBeGreaterThanOrEqual(before + 15 * 60_000);
  });
});

describe("bootOnce", () => {
  const setup = (store: Map<string, string>, failGet = false) => {
    resetBootForTest();
    const wf = () => ({ create: vi.fn() });
    const CACHE = {
      get: vi.fn(async (k: string) => {
        if (failGet) throw new Error("kv down");
        return store.get(k) ?? null;
      }),
      put: vi.fn(async (k: string, v: string) => void store.set(k, v)),
    };
    const env = { SITE_REFRESH_WAKE: wf(), CAMPAIGN_WAKE: wf(), MEAL_FILL_WAKE: wf(), COMPLETE_PLANS_WAKE: wf(), RENEWAL_REMINDERS_WAKE: wf(), CACHE, CF_VERSION_METADATA: { id: "v1" } };
    const waits: Promise<unknown>[] = [];
    const ctx = { waitUntil: (p: Promise<unknown>) => void waits.push(p) };
    return { env, ctx, waits, arm: vi.fn() };
  };

  it("creates wakes and arms the poller when the version key is absent, reading KV once per isolate", async () => {
    const store = new Map<string, string>();
    const t = setup(store);
    bootOnce(t.env, t.ctx, t.arm);
    bootOnce(t.env, t.ctx, t.arm);
    await Promise.all(t.waits);
    expect(t.env.CACHE.get).toHaveBeenCalledTimes(1);
    expect(store.has("wake-bootstrap:v1")).toBe(true);
    expect(t.env.SITE_REFRESH_WAKE.create).toHaveBeenCalledTimes(1);
    expect(t.env.CAMPAIGN_WAKE.create).toHaveBeenCalledTimes(1);
    expect(t.env.MEAL_FILL_WAKE.create).toHaveBeenCalledTimes(1);
    expect((t.env.MEAL_FILL_WAKE.create.mock.calls[0] as any[])[0].id).toMatch(/^meal-/);
    expect((t.env.COMPLETE_PLANS_WAKE.create.mock.calls[0] as any[])[0].id).toMatch(/^plans-/);
    expect((t.env.RENEWAL_REMINDERS_WAKE.create.mock.calls[0] as any[])[0].id).toMatch(/^renewals-/);
    expect(t.arm).toHaveBeenCalledTimes(1);
  });

  it("books no daily pass where DAILY_WAKES is off", async () => {
    const t = setup(new Map());
    bootOnce({ ...t.env, DAILY_WAKES: "off" } as any, t.ctx, t.arm);
    await Promise.all(t.waits);
    expect(t.env.CAMPAIGN_WAKE.create).toHaveBeenCalledTimes(1);
    expect(t.env.COMPLETE_PLANS_WAKE.create).not.toHaveBeenCalled();
    expect(t.env.RENEWAL_REMINDERS_WAKE.create).not.toHaveBeenCalled();
  });

  it("does nothing when this deployment already bootstrapped", async () => {
    const t = setup(new Map([["wake-bootstrap:v1", "1"]]));
    bootOnce(t.env, t.ctx, t.arm);
    await Promise.all(t.waits);
    expect(t.env.CAMPAIGN_WAKE.create).not.toHaveBeenCalled();
    expect(t.env.SITE_REFRESH_WAKE.create).not.toHaveBeenCalled();
    expect(t.env.MEAL_FILL_WAKE.create).not.toHaveBeenCalled();
    expect(t.arm).not.toHaveBeenCalled();
  });

  it("skips (and logs) when the KV read fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const t = setup(new Map(), true);
    bootOnce(t.env, t.ctx, t.arm);
    await Promise.all(t.waits);
    expect(t.env.CAMPAIGN_WAKE.create).not.toHaveBeenCalled();
    expect(t.env.CACHE.put).not.toHaveBeenCalled();
  });
});
