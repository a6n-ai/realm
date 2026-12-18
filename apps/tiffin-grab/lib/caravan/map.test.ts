import { describe, expect, it } from "vitest";
import { toDeliveryInput, toE164, type CaravanRow } from "@/lib/caravan/map";

const row: CaravanRow = {
  deliveryPublicId: "dlv_1",
  orderPublicId: "ord_1",
  date: "2026-12-07",
  category: "Indian",
  name: "Test Customer",
  phone: "(416) 555-0100",
  email: "test@example.com",
  addressLine: "123 Main St",
  addressUnit: "5",
  city: "Toronto",
  postalCode: "M5V 1A1",
  notes: "Ring twice",
  dropOff: null,
  units: 2,
};

describe("toDeliveryInput", () => {
  it("maps a full row", () => {
    expect(toDeliveryInput(row, 1_800_000_000)).toEqual({
      externalId: "dlv_1",
      orderRef: "ord_1",
      date: "2026-12-07",
      revision: 1_800_000_000,
      brand: "Indian",
      name: "Test Customer",
      phone: "+14165550100",
      email: "test@example.com",
      address: { line: "123 Main St", unit: "5", city: "Toronto", region: null, postalCode: "M5V 1A1", country: "CA" },
      point: null,
      notes: "Ring twice",
      load: 2,
      messages: true,
    });
  });

  it("maps a missing or empty email and phone to null", () => {
    const out = toDeliveryInput({ ...row, email: "", phone: null }, 1);
    expect(out.email).toBeNull();
    expect(out.phone).toBeNull();
    expect(toDeliveryInput({ ...row, email: null }, 1).email).toBeNull();
  });

  it("maps an empty unit to null", () => {
    expect(toDeliveryInput({ ...row, addressUnit: "  " }, 1).address.unit).toBeNull();
  });

  it("appends the drop-off to the notes", () => {
    expect(toDeliveryInput({ ...row, dropOff: "Apartment: Lobby" }, 1).notes).toBe("Ring twice\nDrop-off: Apartment: Lobby");
  });

  it("starts with the drop-off when there are no notes", () => {
    expect(toDeliveryInput({ ...row, notes: "", dropOff: "Leave at door" }, 1).notes).toBe("Drop-off: Leave at door");
  });

  it("cuts a 3000-character note to 2000", () => {
    expect(toDeliveryInput({ ...row, notes: "x".repeat(3000) }, 1).notes).toHaveLength(2000);
  });
});

describe("toE164", () => {
  it.each([
    ["(416) 555-0100", "+14165550100"],
    ["1 416 555 0100", "+14165550100"],
    ["416-555-0100", "+14165550100"],
    ["+14165550100", "+14165550100"],
    ["+919876543210", "+919876543210"],
    ["+91 98765 43210", "+919876543210"],
  ])("%s becomes %s", (input, expected) => {
    expect(toE164(input)).toBe(expected);
  });

  it.each([[null], [""], ["  "], ["555-0100"], ["abc"]])("%s becomes null", (input) => {
    expect(toE164(input)).toBeNull();
  });
});
