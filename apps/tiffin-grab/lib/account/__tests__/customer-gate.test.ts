import { NotFoundError } from "@foundry/commons";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getSession = vi.fn();
const read = vi.fn();
vi.mock("@/lib/auth/session", () => ({ getSession: () => getSession() }));
vi.mock("@/lib/services/users.service", () => ({ usersService: { read: (id: string) => read(id) } }));
vi.mock("@/lib/web/navigation", () => ({ redirect: (to: string) => { throw Object.assign(new Error("redirect"), { to }); } }));

const { customerGate } = await import("../customer-gate");
const landsOn = async () => customerGate().then(() => null, (e: { to?: string }) => e.to);

beforeEach(() => {
  getSession.mockResolvedValue({ user: { id: "usr_1", role: "user" } });
  read.mockResolvedValue({ publicId: "usr_1", status: "active" });
});

describe("customerGate", () => {
  it("lets an active customer in with their own row", async () => {
    await expect(customerGate()).resolves.toMatchObject({ session: { user: { id: "usr_1" } }, user: { publicId: "usr_1" } });
    expect(read).toHaveBeenCalledWith("usr_1");
  });
  it("sends a signed-out visitor to sign in", async () => {
    getSession.mockResolvedValue(null);
    expect(await landsOn()).toBe("/login");
    expect(read).not.toHaveBeenCalled();
  });
  it("sends staff to the dashboard", async () => {
    getSession.mockResolvedValue({ user: { id: "usr_2", role: "admin" } });
    expect(await landsOn()).toBe("/dashboard");
    expect(read).not.toHaveBeenCalled();
  });
  it("refuses a deactivated account", async () => {
    read.mockResolvedValue({ publicId: "usr_1", status: "suspended" });
    expect(await landsOn()).toBe("/login?suspended=1");
  });
  it("treats a session whose user is gone as expired", async () => {
    read.mockRejectedValue(new NotFoundError("gone"));
    expect(await landsOn()).toBe("/login");
  });
});
