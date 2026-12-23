import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

const m = vi.hoisted(() => ({ done: vi.fn() }));
vi.mock("@/lib/services/personalization.service", () => ({ personalizationService: { isCompleteForCustomer: m.done } }));

const { enforceWelcome } = await import("@/lib/customer/welcome-gate");

// A refusal is a thrown TanStack redirect; no throw means the visit stays.
async function visit(pathname: string, done: boolean, search = ""): Promise<string | null> {
  m.done.mockResolvedValue(done);
  try {
    await enforceWelcome({ pathname, search });
    return null;
  } catch (e) {
    const href = (e as { options?: { href?: string } }).options?.href;
    if (!href) throw e;
    return href;
  }
}

describe("customer gate: welcome questions", () => {
  beforeEach(() => m.done.mockReset());

  it("sends a family that has not finished them from /me/book to /me/welcome", async () => {
    expect(await visit("/me/book", false)).toBe("/me/welcome");
    expect(await visit("/me", false)).toBe("/me/welcome");
  });
  it("lets them stay on /me/welcome", async () => {
    expect(await visit("/me/welcome", false)).toBeNull();
  });
  it("sends a finished family from /me/welcome to /me, but not with ?edit=1", async () => {
    expect(await visit("/me/welcome", true)).toBe("/me");
    expect(await visit("/me/welcome", true, "?edit=1")).toBeNull();
  });
  it("lets a finished family browse", async () => {
    expect(await visit("/me/book", true)).toBeNull();
  });
});

describe("the gate server function", () => {
  const text = readFileSync("src/lib/customer-shell.fns.ts", "utf8");
  it("checks the session before the welcome rule, so a suspended account goes to /login?suspended=1 (guarded.test.ts covers customerSession)", () => {
    expect(text.indexOf("await customerSession()")).toBeGreaterThan(-1);
    expect(text.indexOf("await customerSession()")).toBeLessThan(text.indexOf("await enforceWelcome("));
  });
});
