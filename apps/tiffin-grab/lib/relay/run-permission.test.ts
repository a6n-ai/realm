import { describe, expect, it } from "vitest";
import { RUN_PERMISSION } from "@/lib/relay/run-permission";

describe("RUN_PERMISSION", () => {
  it("asks for the send verb, not write", () => {
    expect(RUN_PERMISSION).toEqual({ notification: ["send"] });
  });
});
