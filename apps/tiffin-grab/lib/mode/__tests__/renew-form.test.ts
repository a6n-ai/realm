import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ cookie: undefined as string | undefined, orders: [] as string[], open: [] as string[] }));

vi.mock("@/lib/web/headers", () => ({
  headers: async () => new Headers({ host: "app.tiffingrab.ca", "x-route": "/me/renew" }),
  cookies: async () => ({ get: (n: string) => (n === "tg_mode" && state.cookie ? { value: state.cookie } : undefined) }),
}));
vi.mock("@/lib/tenant/resolve-request-org", () => ({ resolveRequestOrg: async () => null }));
vi.mock("../customer-modes", () => ({ customerModes: async () => state.orders }));
vi.mock("../open-modes", () => ({ openModes: async () => state.open }));

import { renewForm } from "@/lib/health-form/renew-form";

describe("renewForm", () => {
  beforeEach(() => {
    state.cookie = "healthy";
    state.orders = ["tiffin"];
  });

  it("stays on the Indian wizard while Health has no open plan", async () => {
    state.open = ["tiffin"];
    expect(await renewForm(1n)).toEqual({ mode: "tiffin", kind: "wizard" });
  });

  it("follows the Health cookie once Health is open", async () => {
    state.open = ["tiffin", "healthy"];
    expect(await renewForm(1n)).toEqual({ mode: "healthy", kind: "health" });
  });
});
