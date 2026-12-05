import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/public-api/load", () => ({ loadPublic: { check: vi.fn(async () => ({})) } }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => null }));
vi.mock("@/lib/auth/guards", () => ({ can: async () => false }));
vi.mock("@/lib/payments/integrations-config", () => ({ integrationsConfigStore: {} }));

// The TanStack Worker hands a handler a plain Request and has no NextRequest or NextResponse.
describe("route handlers given a plain Request", () => {
  it("delivery check refuses a bad postal code", async () => {
    const { GET } = await import("@/app/api/public/v1/delivery/check/route");
    const res = await GET(new Request("http://localhost/api/public/v1/delivery/check?postal=bad"));
    expect(res.status).toBe(400);
  });

  it("the Clover callback sends a stranger to sign in", async () => {
    const { GET } = await import("@/app/api/integrations/clover/callback/route");
    const res = await GET(new Request("http://localhost/api/integrations/clover/callback?code=x"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("http://localhost/login");
  });

  it("none of them leans on Next's request or response classes", () => {
    const routes = execFileSync("git", ["ls-files", "app"], { encoding: "utf8" }).split("\n").filter((f) => /\/route\.tsx?$/.test(f));
    expect(routes.length).toBeGreaterThan(80);
    const leaning = routes.filter((f) => {
      const source = readFileSync(f, "utf8");
      const imported = [...source.matchAll(/^import (?!type\b)\{([^}]*)\} from "next\/server"/gm)].flatMap((m) => m[1]!.split(",").map((n) => n.trim()).filter((n) => n && !n.startsWith("type ")));
      return /\.nextUrl\b/.test(source) || imported.some((n) => n !== "after");
    });
    expect(leaning).toEqual([]);
  });
});
