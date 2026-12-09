import { afterEach, describe, expect, it, vi } from "vitest";
import { syncSessionHint } from "../session-hint";

type Options = { domain?: string; maxAge: number; httpOnly?: boolean };

// The Set-Cookie line the jar would write, or null when nothing was set.
const run = (cookie = "") => {
  const sent = new Map(cookie.split("; ").filter(Boolean).map((p) => p.split("=") as [string, string]));
  let line: string | null = null;
  syncSessionHint(
    { get: (n) => sent.get(n), has: (n) => sent.has(n) },
    { set: (name, value, o) => (line = `${name}=${value}; Max-Age=${(o as Options).maxAge}${(o as Options).domain ? `; Domain=${(o as Options).domain}` : ""}${(o as Options).httpOnly ? "; HttpOnly" : ""}`) },
  );
  return line as string | null;
};

describe("syncSessionHint", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("sets the hint when a session cookie arrives without one", () => {
    vi.stubEnv("AUTH_COOKIE_DOMAIN", "tiffingrab.ca");
    const set = run("__Secure-tiffingrab.session_token=abc");
    expect(set).toMatch(/^tg_signed_in=1;/);
    expect(set).toMatch(/Domain=tiffingrab\.ca/i);
    expect(set).not.toMatch(/HttpOnly/i);
  });

  it("clears a hint left after the session cookie is gone", () => {
    expect(run("tg_signed_in=1")).toMatch(/^tg_signed_in=;.*Max-Age=0/i);
  });

  it("writes nothing when hint and session agree", () => {
    expect(run()).toBeNull();
    expect(run("tiffingrab.session_token=abc; tg_signed_in=1")).toBeNull();
  });
});
