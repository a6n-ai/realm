import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/runtime/env", async (real) => ({ ...(await real<object>()), googleClientId: () => "client-id" }));
vi.mock("@foundry/auth", async (real) => ({ ...(await real<object>()), googleSignInEnabled: () => false }));

const { loginPageData } = await import("../login.page-data");
const { signupTarget } = await import("../signup-target");

const cookie = JSON.stringify({ email: "someone@example.com", name: "Someone", method: "email" });

describe("loginPageData", () => {
  it("sends a signed-in visitor to their own home", () => {
    expect(loginPageData({ role: "admin", locked: false, lastUserCookie: undefined })).toEqual({ redirectTo: "/dashboard" });
    expect(loginPageData({ role: "user", locked: false, lastUserCookie: cookie })).toEqual({ redirectTo: "/me" });
  });

  it("keeps a locked session on the form for its PIN, naming no earlier visitor", () => {
    expect(loginPageData({ role: "admin", locked: true, lastUserCookie: cookie })).toEqual({ form: { canUsePin: true, googleClientId: null, lastUser: null } });
  });

  it("offers a signed-out visitor to continue as the last one on this device", () => {
    const data = loginPageData({ role: null, locked: false, lastUserCookie: cookie });
    expect(data).toMatchObject({ form: { canUsePin: false, lastUser: { email: "someone@example.com", maskedEmail: "so•••@example.com" } } });
    expect(JSON.parse(JSON.stringify(data))).toEqual(data);
  });
});

describe("signupTarget", () => {
  it("keeps the referral code on the way to /subscribe", () => {
    expect(signupTarget("AB 12&x")).toBe("/subscribe?ref=AB%2012%26x");
    expect(signupTarget(undefined)).toBe("/subscribe");
  });
});
