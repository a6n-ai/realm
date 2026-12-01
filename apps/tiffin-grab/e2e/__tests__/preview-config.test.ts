import { afterEach, describe, expect, it, vi } from "vitest";

const DB = "postgres://ci:ci@localhost:5499/tiffin_baseline";
const load = async () => {
  vi.resetModules();
  return (await import("../playwright.config")).default;
};

describe("playwright preview mode", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("starts its own workerd preview against the disposable database", async () => {
    vi.stubEnv("E2E_PREVIEW", "1");
    vi.stubEnv("DATABASE_URL", DB);
    vi.stubEnv("E2E_BASE_URL", undefined);
    const config = await load();
    expect(config.use?.baseURL).toBe("http://localhost:8787");
    expect(config.webServer).toMatchObject({
      url: "http://localhost:8787/login",
      cwd: process.cwd(),
      reuseExistingServer: false,
      env: { CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE: DB },
    });
    expect(config.globalSetup).toBe(`${process.cwd()}/e2e/preview-db.ts`);
  });
  it("serves the preview as localhost, not as the first production route", async () => {
    vi.stubEnv("E2E_PREVIEW", "1");
    vi.stubEnv("DATABASE_URL", DB);
    const config = await load();
    expect(config.webServer).toMatchObject({ command: expect.stringContaining("--local-upstream localhost:8787") });
  });
  it.each([undefined, "postgres://u@localhost:5432/tiffin"])("refuses database %s", async (url) => {
    vi.stubEnv("E2E_PREVIEW", "1");
    vi.stubEnv("DATABASE_URL", url);
    await expect(load()).rejects.toThrow(/DATABASE_URL|disposable/);
  });
  it("keeps the dev server flow without E2E_PREVIEW", async () => {
    vi.stubEnv("E2E_PREVIEW", undefined);
    vi.stubEnv("E2E_BASE_URL", undefined);
    const config = await load();
    expect(config.use?.baseURL).toBe("http://localhost:3000");
    expect(config.webServer).toBeUndefined();
    expect(config.globalSetup).toBeUndefined();
  });
});
