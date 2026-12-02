import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../preview-guard", () => ({ assertPreviewReady: vi.fn() }));

const DB = "postgres://ci:ci@localhost:5499/tiffin_baseline";
const load = async () => {
  vi.resetModules();
  return (await import("../playwright.config")).default;
};
const reporters = (config: Awaited<ReturnType<typeof load>>) => (config.reporter as unknown as [string, unknown?][]).map(([name]) => name);

describe("playwright preview mode", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("starts its own workerd preview against the disposable database", async () => {
    vi.stubEnv("E2E_PREVIEW", "1");
    vi.stubEnv("DATABASE_URL", DB);
    vi.stubEnv("E2E_BASE_URL", undefined);
    const config = await load();
    expect(config.use?.baseURL).toBe("http://localhost:8787");
    expect(config.webServer).toMatchObject([
      {
        url: "http://localhost:8787/login",
        cwd: process.cwd(),
        reuseExistingServer: false,
        env: { CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE: DB },
      },
      {
        command: expect.stringContaining("pnpm start:preview"),
        url: "http://localhost:8788/cdn-cgi/local/explorer/api/local/workers",
        cwd: process.cwd(),
        reuseExistingServer: false,
        env: { CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE: DB },
      },
    ]);
    expect(config.globalSetup).toBe(`${process.cwd()}/e2e/preview-db.ts`);
  });
  it("checks the build and .dev.vars before starting the preview", async () => {
    vi.stubEnv("E2E_PREVIEW", "1");
    vi.stubEnv("DATABASE_URL", DB);
    await load();
    const { assertPreviewReady } = await import("../preview-guard");
    expect(assertPreviewReady).toHaveBeenCalledWith(process.cwd());
  });
  it("keeps the Worker's output so failures reach the log", async () => {
    vi.stubEnv("E2E_PREVIEW", "1");
    vi.stubEnv("DATABASE_URL", DB);
    const config = await load();
    expect(config.webServer).toMatchObject([{ stdout: "pipe" }, { stdout: "pipe" }]);
  });
  it("refuses to run the specs against a different server than the preview", async () => {
    vi.stubEnv("E2E_PREVIEW", "1");
    vi.stubEnv("DATABASE_URL", DB);
    vi.stubEnv("E2E_BASE_URL", "http://localhost:3000");
    await expect(load()).rejects.toThrow(/E2E_BASE_URL/);
    vi.stubEnv("E2E_BASE_URL", "http://localhost:8787");
    await expect(load()).resolves.toBeDefined();
  });
  it("writes a json report so skip reasons survive a green run", async () => {
    vi.stubEnv("E2E_PREVIEW", undefined);
    expect(reporters(await load())).toContain("json");
  });
  it("serves the preview as localhost, not as the first production route", async () => {
    vi.stubEnv("E2E_PREVIEW", "1");
    vi.stubEnv("DATABASE_URL", DB);
    const config = await load();
    expect(config.webServer).toMatchObject([{ command: expect.stringContaining("--local-upstream localhost:8787") }, {}]);
    expect(config.webServer).toMatchObject([{ command: expect.stringContaining("--config wrangler.jsonc") }, {}]);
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

describe("twin projects for the TanStack Worker", () => {
  afterEach(() => vi.unstubAllEnvs());
  const projectsOf = async () => {
    vi.stubEnv("E2E_PREVIEW", "1");
    vi.stubEnv("DATABASE_URL", "postgres://ci:ci@localhost:5499/tiffin_baseline");
    vi.stubEnv("E2E_BASE_URL", undefined);
    return (await load()).projects ?? [];
  };

  it.each(["public", "admin", "customer"])("runs the ported %s specs against :8788 in preview mode", async (area) => {
    const twin = (await projectsOf()).find((p) => p.name === `${area}-start`);
    expect(twin?.use?.baseURL).toBe("http://localhost:8788");
    expect(twin?.testMatch).toBeInstanceOf(RegExp);
    const { PORTED_SPECS } = await import("../ported-specs");
    const match = twin!.testMatch as RegExp;
    for (const spec of PORTED_SPECS.filter((s) => s.startsWith(`e2e/${area}/`))) expect(match.test(spec)).toBe(true);
    expect(match.test(`e2e/${area}/not-ported.spec.ts`)).toBe(false);
  });

  it("keeps each twin on the storage state of its area", async () => {
    const projects = await projectsOf();
    expect(projects.find((p) => p.name === "admin-start")?.use?.storageState).toMatch(/admin\.json$/);
    expect(projects.find((p) => p.name === "customer-start")?.use?.storageState).toMatch(/customer\.json$/);
    expect(projects.find((p) => p.name === "public-start")?.use?.storageState).toBeUndefined();
  });

  it("has no twin outside preview mode, where the second Worker does not exist", async () => {
    vi.stubEnv("E2E_PREVIEW", undefined);
    vi.stubEnv("E2E_BASE_URL", undefined);
    const names = ((await load()).projects ?? []).map((p) => p.name);
    expect(names.filter((n) => n?.endsWith("-start"))).toEqual([]);
  });
});

describe("ported specs", () => {
  it("import the shared fixtures, whose served-by guard stops a -start run from passing on the Next Worker", async () => {
    const { readFileSync } = await import("node:fs");
    const { PORTED_SPECS } = await import("../ported-specs");
    for (const spec of PORTED_SPECS) expect(readFileSync(spec, "utf8"), spec).toMatch(/from "\.\.\/fixtures"/);
  });
});
