import { beforeEach, describe, expect, it, vi } from "vitest";

const runCronJob = vi.hoisted(() => vi.fn());
vi.mock("@/lib/cron/run", () => ({ runCronJob }));

import { POST } from "./route";

const req = (auth?: string) =>
  new Request("https://internal/api/cron/meal-fill", { method: "POST", headers: auth ? { authorization: auth } : {} });

beforeEach(() => {
  runCronJob.mockReset();
  vi.stubEnv("CRON_SECRET", "s3cret");
});

describe("meal-fill route", () => {
  it("401s without bearer", async () => {
    expect((await POST(req())).status).toBe(401);
    expect(runCronJob).not.toHaveBeenCalled();
  });
  it("runs meal-fill recorded in cron_runs and returns the summary", async () => {
    const summary = { checked: 2, filled: 1, valid: 1, skipped: 0, unfixable: 0, failed: 0 };
    runCronJob.mockResolvedValue({ ok: true, summary });
    expect(await (await POST(req("Bearer s3cret"))).json()).toEqual({ ok: true, ...summary });
    expect(runCronJob).toHaveBeenCalledWith("meal-fill", "schedule");
  });
  it("500s on failure so the Workflow step retries", async () => {
    runCronJob.mockResolvedValue({ ok: false, error: "x" });
    expect((await POST(req("Bearer s3cret"))).status).toBe(500);
  });
});
