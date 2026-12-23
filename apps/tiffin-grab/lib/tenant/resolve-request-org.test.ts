import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/web/headers", () => ({
  headers: vi.fn(),
}));

import { headers } from "@/lib/web/headers";
import { notFound } from "@/lib/web/navigation";
import { resolveRequestOrg } from "./resolve-request-org";

describe("resolveRequestOrg", () => {
  it("returns the org id from the x-realm-org-id header", async () => {
    vi.mocked(headers).mockResolvedValue(new Headers({ "x-realm-org-id": "org_abc123" }) as never);
    expect(await resolveRequestOrg()).toBe("org_abc123");
  });

  it("returns null when the header is absent", async () => {
    vi.mocked(headers).mockResolvedValue(new Headers() as never);
    expect(await resolveRequestOrg()).toBeNull();
  });

  it("rethrows framework control-flow errors instead of returning brand", async () => {
    let err: unknown;
    try {
      notFound();
    } catch (e) {
      err = e;
    }
    vi.mocked(headers).mockRejectedValue(err);
    await expect(resolveRequestOrg()).rejects.toBe(err);
  });

  it("returns null for a plain error outside a request", async () => {
    vi.mocked(headers).mockRejectedValue(new Error("headers was called outside a request scope"));
    expect(await resolveRequestOrg()).toBeNull();
  });
});
