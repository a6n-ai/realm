import { describe, expect, it, vi } from "vitest";

const done: string[] = [];
vi.mock("@foundry/cloud/background", () => ({ runInBackground: (task: () => Promise<unknown>) => void task() }));
vi.mock("@/lib/cache", () => ({ sharedCache: (name: string) => ({ evictAll: async () => void done.push(`evict ${name}`) }) }));
vi.mock("@/lib/landing/edge-purge", () => ({ purgeEdgePages: async () => void done.push("purge") }));
vi.mock("@/lib/runtime/workflow-wake", () => ({ scheduleSiteRefreshWake: async () => {} }));
vi.mock("@/lib/landing/site-boundaries", () => ({ computeSiteNextAt: async () => 0 }));
vi.mock('@/lib/settings', () => ({ getAppSettings: async () => ({ timezone: "America/Toronto" }) }));

const { revalidateSitePaths } = await import("../revalidate-site");

describe("a site edit", () => {
  it("evicts the shared public answers and purges the edge copies", () => {
    revalidateSitePaths();
    expect(done).toEqual(["evict public-api", "purge"]);
  });
});
