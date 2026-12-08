import { describe, expect, it, vi } from "vitest";

// On Workers a module that reads `db` while loading crashes the whole isolate (global scope).
vi.mock("@/db/client", async (original) => ({
  ...(await original<typeof import("@/db/client")>()),
  db: new Proxy({}, { get: (_, key) => { throw new Error(`db.${String(key)} read at module load`); } }),
}));

describe("API route modules", () => {
  const routes = import.meta.glob("../routes/api/**/*.{ts,tsx}");

  it("load without touching the database", async () => {
    expect(Object.keys(routes).length).toBeGreaterThan(10);
    const failed: string[] = [];
    for (const [path, load] of Object.entries(routes)) {
      await load().catch((e: Error) => failed.push(`${path}: ${e.message}`));
    }
    expect(failed).toEqual([]);
  }, 60_000);

  it("includes the campaign lists module", async () => {
    await expect(import("@/lib/notifications/lists")).resolves.toBeDefined();
  });
});
