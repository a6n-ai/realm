import { ForbiddenError } from "@foundry/commons";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EmbedSessionError, mintEmbedSession } from "./embed-session";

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

  it("throws a not_configured error when the brand has no key, without calling Relay", async () => {
    const fetch = vi.fn();
    const missing = await call(fetch, { brand: "health", env: { RELAY_API_KEY: "test-key-tiffin" } }).catch((e) => e);
    expect(missing).toBeInstanceOf(EmbedSessionError);
    expect(missing.code).toBe("not_configured");
    const empty = await call(fetch, { env: { RELAY_API_KEY: "" } }).catch((e) => e);
    expect(empty.code).toBe("not_configured");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("maps Relay's origin refusal to origin_not_allowed and carries nothing else", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: "origin not registered" }), { status: 400 }));
    const err = await call(fetch).catch((e) => e);
    expect(err).toBeInstanceOf(EmbedSessionError);
    expect(err.code).toBe("origin_not_allowed");
    expect(err.message).not.toContain("origin not registered");
  });

  it("maps any other Relay refusal to refused, never echoing its message, the key or the token", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: "bad key test-key-tiffin rs_test-token" }), { status: 401 }));
    const err = await call(fetch).catch((e) => e);
    expect(err.code).toBe("refused");
    expect(JSON.stringify({ message: err.message, code: err.code })).not.toMatch(/test-key|rs_test/);
  });

  it("treats an unreachable Relay as refused", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const err = await call(vi.fn().mockRejectedValue(new TypeError("fetch failed"))).catch((e) => e);
    expect(err.code).toBe("refused");
  });

  it("logs a Relay failure without the key or the token", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: "bad key test-key-tiffin" }), { status: 401 }));
    await expect(call(fetch)).rejects.toBeInstanceOf(EmbedSessionError);
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).toContain("401");
    expect(logged).not.toContain("test-key-tiffin");
  });
});
