import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/web/navigation", () => ({ redirect: (to: string) => { throw new Error(`redirect:${to}`); } }));
const getSession = vi.fn(async (): Promise<unknown> => null);
vi.mock("@/lib/auth/session", () => ({ getSession }));
const requireActiveUser = vi.fn(async () => ({ passwordSet: false }));
vi.mock("@/lib/account/current-user", () => ({ requireActiveUser }));
const hasPassword = vi.fn(async () => true);
vi.mock("@/lib/services/users.service", () => ({ usersService: { hasPassword } }));

const { noAccessGate, setPasswordGate } = await import("../auth-gates");
const { invitationError } = await import("../invitation-error");
const session = { user: { id: "usr_1", email: "someone@example.com" } };

beforeEach(() => vi.clearAllMocks());

describe("invitationError", () => {
  it("gives every dead invitation the same refusal, and any other code the expired-link one", () => {
    expect(invitationError(undefined)).toBeNull();
    expect(invitationError("invitation")).toMatch(/no longer valid/);
    expect(invitationError("INVALID_TOKEN")).toMatch(/expired or was already used/);
    expect(invitationError("<b>x</b>")).toBe(invitationError("INVALID_TOKEN"));
  });
});

describe("setPasswordGate", () => {
  it("needs a session", async () => {
    await expect(setPasswordGate()).rejects.toThrow("redirect:/login");
    expect(requireActiveUser).not.toHaveBeenCalled();
  });

  it("never replays for someone who already has a password of their own", async () => {
    getSession.mockResolvedValueOnce(session);
    requireActiveUser.mockResolvedValueOnce({ passwordSet: true });
    await expect(setPasswordGate()).rejects.toThrow("redirect:/dashboard");
  });

  it("opens for a signed-in account without one", async () => {
    getSession.mockResolvedValueOnce(session);
    await expect(setPasswordGate()).resolves.toBeUndefined();
  });
});

describe("noAccessGate", () => {
  it("needs a session and names only its own email", async () => {
    await expect(noAccessGate()).rejects.toThrow("redirect:/login");
    getSession.mockResolvedValueOnce(session);
    await expect(noAccessGate()).resolves.toEqual({ email: "someone@example.com" });
  });
});
