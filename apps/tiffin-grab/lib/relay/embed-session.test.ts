import { ForbiddenError } from "@foundry/commons";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mintEmbedSession, RelayNotConfiguredError } from "./embed-session";

const env = { RELAY_API_KEY: "test-key-tiffin", RELAY_API_KEY_HEALTH: "test-key-health" };
const ok = () => new Response(JSON.stringify({ data: { token: "test-token", expiresAt: 1234 } }), { status: 200 });
const call = (fetch: typeof globalThis.fetch, over: Partial<Parameters<typeof mintEmbedSession>[0]> = {}) =>
  mintEmbedSession({ brand: "tiffin", notification: ["read", "write", "send"], subjectId: "u1", origin: "https://app.example.test", env, fetch, ...over });

afterEach(() => vi.restoreAllMocks());

describe("mintEmbedSession", () => {
  it("posts the grants, origin and subject with the brand key and returns only token and expiry", async () => {
    const fetch = vi.fn().mockResolvedValue(ok());
    await expect(call(fetch)).resolves.toEqual({ token: "test-token", expiresAt: 1234 });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toMatch(/\/api\/v1\/sessions$/);
    expect(init.headers.authorization).toBe("Bearer test-key-tiffin");
    expect(JSON.parse(init.body)).toEqual({
      subject: { id: "u1" },
      grants: { campaign: ["read", "write", "send"], template: ["read", "write"], log: ["read"] },
      origin: "https://app.example.test",
    });
  });

  it("uses the health key for the health brand", async () => {
    const fetch = vi.fn().mockResolvedValue(ok());
    await call(fetch, { brand: "health" });
    expect(fetch.mock.calls[0]![1].headers.authorization).toBe("Bearer test-key-health");
  });

  it("grants no more than the caller's verbs", async () => {
    const fetch = vi.fn().mockResolvedValue(ok());
    await call(fetch, { notification: ["read"] });
    expect(JSON.parse(fetch.mock.calls[0]![1].body).grants).toEqual({ campaign: ["read"], log: ["read"] });
  });

  it("refuses a caller with no notification verbs without calling Relay", async () => {
    const fetch = vi.fn();
    await expect(call(fetch, { notification: [] })).rejects.toBeInstanceOf(ForbiddenError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("throws a typed not-configured error when the brand has no key", async () => {
    const fetch = vi.fn();
    await expect(call(fetch, { brand: "health", env: { RELAY_API_KEY: "test-key-tiffin" } })).rejects.toBeInstanceOf(RelayNotConfiguredError);
    await expect(call(fetch, { env: { RELAY_API_KEY: "" } })).rejects.toBeInstanceOf(RelayNotConfiguredError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("logs a Relay failure without the key or the token", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: "bad key test-key-tiffin" }), { status: 401 }));
    await expect(call(fetch)).rejects.toThrow("Relay refused the session");
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).toContain("401");
    expect(logged).not.toContain("test-key-tiffin");
  });
});
