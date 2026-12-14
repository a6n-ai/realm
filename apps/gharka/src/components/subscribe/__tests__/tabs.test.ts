import { describe, expect, it } from "vitest";
import type { Me } from "../../../lib/subscribe/me.fns";
import { customerTabs } from "../tabs";

const ok = (referrals: boolean) => ({ state: "ok", referrals }) as Me;

describe("customerTabs", () => {
  it("shows none until someone is signed in", () => {
    expect(customerTabs({ state: "signed_out" })).toEqual([]);
    expect(customerTabs({ state: "conflict" })).toEqual([]);
  });

  it("adds Refer only while referrals pay", () => {
    expect(customerTabs(ok(false))).toEqual(["deliveries", "support", "account"]);
    expect(customerTabs(ok(true))).toEqual(["deliveries", "support", "refer", "account"]);
  });
});
