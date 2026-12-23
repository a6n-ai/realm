// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

const authSignOut = vi.fn(async () => ({ data: null, error: null }));
vi.mock("better-auth/react", () => ({ createAuthClient: () => ({ signOut: authSignOut }) }));
vi.mock("better-auth/client/plugins", () => ({ emailOTPClient: () => ({}) }));

const { signOut } = await import("../client");

describe("signOut", () => {
  it("drops this tab's plan draft so the next sign-in starts clean", async () => {
    sessionStorage.setItem("tiffin.wizard", "{}");
    sessionStorage.setItem("tiffin.wizard.step", "3");
    sessionStorage.setItem("tiffin.wizard.origin", "renew");
    sessionStorage.setItem("tiffin.wizard.postal", "{}");
    sessionStorage.setItem("tiffin.quote.codes", "[\"SAVE10\"]");
    sessionStorage.setItem("tiffin.quote.coins", "40");
    sessionStorage.setItem("other.key", "kept");

    await signOut();

    expect(authSignOut).toHaveBeenCalled();
    expect(Object.keys(sessionStorage)).toEqual(["other.key"]);
  });

  it("leaves by a full page load, so nothing loaded for this user stays in memory", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { assign });

    await signOut();
    expect(assign).toHaveBeenCalledWith("/login");

    assign.mockClear();
    authSignOut.mockResolvedValueOnce({ data: null, error: { message: "offline" } as never });
    await signOut();
    expect(assign).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
