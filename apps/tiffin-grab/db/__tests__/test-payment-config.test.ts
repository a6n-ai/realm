import { describe, expect, it } from "vitest";
import { testPaymentConfig } from "../test-payment-config";

const seeded = {
  methods: [
    { id: "cash", kind: "manual", label: "Cash on delivery", taxes: [], enabled: true },
    { id: "etransfer", kind: "manual", label: "Interac e-Transfer", taxes: [], enabled: false },
  ],
};

describe("testPaymentConfig", () => {
  it("clears every rail for the db tests, so orders take the simulated path", () => {
    expect(testPaymentConfig("db", seeded)).toBeNull();
  });
  it("turns Interac e-Transfer on for the browser specs and leaves the other methods alone", () => {
    const cfg = testPaymentConfig("e2e", seeded)!;
    expect(cfg.methods.find((m) => m.id === "etransfer")?.enabled).toBe(true);
    expect(cfg.methods.find((m) => m.id === "cash")).toEqual(seeded.methods[0]);
  });
  it("adds Interac e-Transfer when nothing is configured yet", () => {
    expect(testPaymentConfig("e2e", null)?.methods).toEqual([
      { id: "etransfer", kind: "manual", label: "Interac e-Transfer", taxes: [], enabled: true },
    ]);
  });
});
