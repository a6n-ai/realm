import { describe, expect, it, vi } from "vitest";

vi.mock("@foundry/auth", async (real) => ({ ...(await real<object>()), googleSignInEnabled: () => false }));

const { loginPageData } = await import("../login.page-data");
const { setPasswordPageData } = await import("../set-password.page-data");
const { noAccessPageData } = await import("../no-access.page-data");

const cookie = JSON.stringify({ email: "someone@example.com", name: "Someone", method: "email" });

describe("loginPageData", () => {
  it("sends a signed-in, active visitor to their own home", () => {
    expect(loginPageData({ role: "admin", status: "active", lastUserCookie: undefined })).toEqual({ redirectTo: "/dashboard" });
    expect(loginPageData({ role: "user", status: "active", lastUserCookie: cookie })).toEqual({ redirectTo: "/me" });
  });

  it("keeps a suspended or row-less session on the form, so /login?suspended=1 cannot loop", () => {
    expect(loginPageData({ role: "admin", status: "suspended", lastUserCookie: undefined })).toHaveProperty("form");
    expect(loginPageData({ role: "admin", status: null, lastUserCookie: undefined })).toHaveProperty("form");
  });

  it("offers a signed-out visitor to continue as the last one on this device", () => {
    const data = loginPageData({ role: null, status: null, lastUserCookie: cookie });
    expect(data).toMatchObject({ form: { googleClientId: null, lastUser: { email: "someone@example.com", maskedEmail: "so•••@example.com" } } });
    expect(JSON.parse(JSON.stringify(data))).toEqual(data);
  });
});

describe("setPasswordPageData", () => {
  it("sends a signed-out visitor to sign in", () => {
    expect(setPasswordPageData({ role: null, passwordSet: null })).toEqual({ redirectTo: "/login" });
  });
  it("sends a session without an account row to sign in", () => {
    expect(setPasswordPageData({ role: "admin", passwordSet: null })).toEqual({ redirectTo: "/login" });
  });
  it("sends someone whose password is already set to their home", () => {
    expect(setPasswordPageData({ role: "admin", passwordSet: true })).toEqual({ redirectTo: "/dashboard" });
    expect(setPasswordPageData({ role: "user", passwordSet: true })).toEqual({ redirectTo: "/me" });
  });
  it("shows the form while the password is unset", () => {
    expect(setPasswordPageData({ role: "user", passwordSet: false })).toEqual({});
  });
});

describe("noAccessPageData", () => {
  it("sends a signed-out visitor to sign in", () => {
    expect(noAccessPageData(null)).toEqual({ redirectTo: "/login" });
  });
  it("returns only the signed-in email", () => {
    expect(noAccessPageData({ user: { email: "a@b.co" } })).toEqual({ email: "a@b.co" });
  });
});
