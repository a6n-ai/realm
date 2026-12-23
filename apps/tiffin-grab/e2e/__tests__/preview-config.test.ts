import { afterEach, describe, expect, it, vi } from "vitest";

const load = async () => {
  vi.resetModules();
  return (await import("../playwright.config")).default;
};
const reporters = (config: Awaited<ReturnType<typeof load>>) => (config.reporter as unknown as [string, unknown?][]).map(([name]) => name);

describe("playwright preview mode", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("builds and serves the TanStack Worker on the local D1", async () => {
    vi.stubEnv("E2E_PREVIEW", "1");
    vi.stubEnv("E2E_BASE_URL", undefined);
    const config = await load();
    expect(config.use?.baseURL).toBe("http://localhost:8788");
    expect(config.webServer).toMatchObject([
      {
        command: expect.stringMatching(/^pnpm start:build && cp \.dev\.vars dist\/server\/\.dev\.vars && pnpm exec wrangler dev .*--persist-to \.wrangler\/e2e .*BETTER_AUTH_URL:http:\/\/localhost:8788/),
        url: "http://localhost:8788/cdn-cgi/local/explorer/api/local/workers",
        cwd: process.cwd(),
        reuseExistingServer: false,
        stdout: "pipe",
      },
    ]);
    expect(config.globalSetup).toBeUndefined();
  });
  it("refuses to run the specs against a different server than the preview", async () => {
    vi.stubEnv("E2E_PREVIEW", "1");
    vi.stubEnv("E2E_BASE_URL", "http://localhost:3001");
    await expect(load()).rejects.toThrow(/E2E_BASE_URL/);
    vi.stubEnv("E2E_BASE_URL", "http://localhost:8788");
    await expect(load()).resolves.toBeDefined();
  });
  it("writes a json report so skip reasons survive a green run", async () => {
    vi.stubEnv("E2E_PREVIEW", undefined);
    expect(reporters(await load())).toContain("json");
  });
  it("keeps the dev server flow without E2E_PREVIEW", async () => {
    vi.stubEnv("E2E_PREVIEW", undefined);
    vi.stubEnv("E2E_D1", undefined);
    vi.stubEnv("E2E_BASE_URL", undefined);
    const config = await load();
    expect(config.use?.baseURL).toBe("http://localhost:3001");
    expect(config.webServer).toBeUndefined();
    expect(config.globalSetup).toBeUndefined();
    expect((config.projects ?? []).map((p) => p.name)).not.toContain("start");
  });
  it("runs every area, and the TanStack-only specs, against the one preview", async () => {
    vi.stubEnv("E2E_PREVIEW", "1");
    vi.stubEnv("E2E_BASE_URL", undefined);
    const names = ((await load()).projects ?? []).map((p) => p.name);
    expect(names).toEqual(["setup-admin", "setup-customer", "public", "admin", "start", "customer"]);
  });
});
