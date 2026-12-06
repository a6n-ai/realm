import { describe, expect, it } from "vitest";
import { driverNote, type DayDeliveryRow } from "@/lib/deliveries/day-deliveries";
import { stopNotes, tripDetail } from "../trip-notes";

describe("driver note", () => {
  it("puts the drop-off ahead of the address note, and is null when both are empty", () => {
    expect(driverNote("Apartment: Lobby", " Buzz 1185 ")).toBe("Apartment: Lobby · Buzz 1185");
    expect(driverNote(null, "Buzz 1185")).toBe("Buzz 1185");
    expect(driverNote("Home", "  ")).toBe("Home");
    expect(driverNote(null, null)).toBeNull();
  });

  it("leads the stop notes with the unit, then the same note the label prints", () => {
    const trip = { coverage: "Covers Mon + Tue · 2 tiffins", dishLines: ["Mon: Dal"] };
    expect(stopNotes(" 5 ", "Apartment: Lobby · Buzz 1185", trip)).toBe(
      "Unit 5\nApartment: Lobby · Buzz 1185\nCovers Mon + Tue · 2 tiffins\nMon: Dal",
    );
    expect(stopNotes(null, null, { coverage: null, dishLines: [] })).toBe("");
  });
});

describe("trip detail", () => {
  const row = (ordering: "days" | "quantity", tiffinUnits: number) =>
    ({ delivery: { deliveryDate: "2030-01-06", coversDates: null, tiffinUnits }, order: { ordering, persons: 1 } }) as unknown as DayDeliveryRow;

  it("counts a meal delivery in meals, never as extra tiffins", () => {
    expect(tripDetail(row("quantity", 7))).toEqual({ covered: ["2030-01-06"], units: 7, extraTiffins: 0, coverage: "7 meals" });
    expect(tripDetail(row("quantity", 1)).coverage).toBe("1 meal");
    expect(tripDetail(row("days", 2))).toMatchObject({ extraTiffins: 1, coverage: "2 tiffins" });
  });
});
