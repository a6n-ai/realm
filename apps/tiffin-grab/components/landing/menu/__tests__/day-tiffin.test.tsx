// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DayTiffin, type TiffinDay } from "../day-tiffin";

afterEach(cleanup);

const entry = (key: string, today: boolean): TiffinDay => ({ key, label: key, short: key, date: "Oct 18", today, popular: [], tiers: [{ row: "Sabzi", dishes: ["Aloo", "Paneer"] }] });

describe("DayTiffin", () => {
  it("a meal week is one list of meals", () => {
    render(<DayTiffin days={[entry("This week", true)]} unit="meal" />);
    expect(screen.getByRole("heading", { name: "This week’s meals" })).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "This week’s meals by category" })).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText("Pick one")).toBeNull();
  });
  it("Indian days are unchanged", () => {
    render(<DayTiffin days={[entry("Monday", true), entry("Tuesday", false)]} />);
    expect(screen.getByRole("heading", { name: /^Today’s tiffin/ })).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Monday tiffin, tier by tier" })).toBeInTheDocument();
    expect(screen.getAllByRole("button")).toHaveLength(2);
    expect(screen.getByText("Pick one")).toBeInTheDocument();
  });
});
