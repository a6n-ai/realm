import { describe, expect, it } from "vitest";
import { PUBLIC_API } from "@/lib/routing/front-door";

describe("/api/health access", () => {
  it("is reachable without signing in", () => {
    expect(PUBLIC_API).toContain("/api/health");
  });
});
