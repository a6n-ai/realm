// @vitest-db
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ installed: false, pull: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: async () => null }));
vi.mock("@/lib/payments/integrations-config", () => ({ isInstalled: async () => h.installed }));
vi.mock("@/lib/optimoroute/completions", () => ({ pullCompletions: h.pull }));

const { runCronJob } = await import("../run");

beforeEach(() => {
  h.installed = false;
  h.pull.mockReset();
  h.pull.mockResolvedValue({ outcomes: [], pendingCount: 0, unmatched: [], ambiguous: [] });
});

describe("pull-completions cron", () => {
  it("returns quietly when OptimoRoute is not installed", async () => {
    const r = await runCronJob("pull-completions", "schedule");
    expect(r).toMatchObject({ ok: true, summary: { skipped: "off" } });
    expect(h.pull).not.toHaveBeenCalled();
  });

  it("pulls both days when installed", async () => {
    h.installed = true;
    const r = await runCronJob("pull-completions", "schedule");
    expect(r.ok).toBe(true);
    expect(h.pull).toHaveBeenCalledTimes(2);
  });
});
