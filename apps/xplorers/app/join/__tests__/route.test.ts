import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ value: null as null | { user: { id: string; role: string } } }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => session.value }));
const acceptInvite = vi.hoisted(() => vi.fn(async () => true));
vi.mock("@/lib/services/friends.service", () => ({ friendsService: { acceptInvite } }));

const { GET } = await import("../route");
const ORIGIN = "http://localhost:3002";
const REF = "priya.s-0123456789ab";
const req = (ref: string) => new Request(`${ORIGIN}/join?ref=${encodeURIComponent(ref)}`);

beforeEach(() => {
  session.value = null;
  acceptInvite.mockClear();
});

describe("/join", () => {
  it("signed out: keeps the ref in a cookie and sends them to sign up", async () => {
    const res = await GET(req("Priya.S-0123456789AB"));
    expect(res.headers.get("location")).toBe(`${ORIGIN}/signup`);
    expect(res.headers.get("set-cookie")).toMatch(new RegExp(`^friend_ref=${REF}; .*HttpOnly`));
  });

  it("drops junk and bare usernames", async () => {
    for (const bad of ["<script>", "priya.s"]) {
      const res = await GET(req(bad));
      expect(res.headers.get("set-cookie")).toBeNull();
    }
  });

  it("signed-in customer: never befriends on a GET, asks on the Friends page instead", async () => {
    session.value = { user: { id: "usr_me", role: "user" } };
    const res = await GET(req(REF));
    expect(acceptInvite).not.toHaveBeenCalled();
    expect(res.headers.get("set-cookie")).toContain(`friend_ref=${REF};`);
    expect(res.headers.get("location")).toBe(`${ORIGIN}/me/friends`);
  });

  it("staff get no invite cookie", async () => {
    session.value = { user: { id: "usr_staff", role: "admin" } };
    const res = await GET(req(REF));
    expect(res.headers.get("set-cookie")).toBeNull();
  });
});
