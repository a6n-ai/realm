// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { formatDateOnly } from "@/lib/format/datetime";
import { DAY_COLUMNS, type PosterItem } from "@/lib/menu/poster";
import { WeeklyMenuPoster } from "../weekly-menu-poster";

afterEach(cleanup);

const items: PosterItem[] = [
  { dayOfWeek: "sun", slot: "meals", dishName: "Pesto Bowl", position: 1 },
  { dayOfWeek: "wed", slot: "meals", dishName: "Lemon Rice", position: 1 },
];
const props = { titlePrefix: "Menu", weekStart: "2026-10-18", slots: [{ key: "meals", label: "Meals" }], items, accent: "#16a34a" };

describe("WeeklyMenuPoster", () => {
  it("a meal week is one column", () => {
    render(<WeeklyMenuPoster {...props} ordering="quantity" />);
    expect(screen.getByText("This week")).toBeInTheDocument();
    for (const c of DAY_COLUMNS) expect(screen.queryByText(c.label)).toBeNull();
    expect(screen.getByText("Pesto Bowl")).toBeInTheDocument();
    expect(screen.getByText("Lemon Rice")).toBeInTheDocument();
    expect(screen.getByText(formatDateOnly("2026-10-18", { mode: "short" }))).toBeInTheDocument();
    expect(screen.getByText("Start my meal plan →")).toBeInTheDocument();
  });
  it("day weeks keep six columns", () => {
    render(<WeeklyMenuPoster {...props} />);
    for (const c of DAY_COLUMNS) expect(screen.getByText(c.label)).toBeInTheDocument();
    expect(screen.queryByText("This week")).toBeNull();
    expect(screen.getByText("Build my tiffin →")).toBeInTheDocument();
  });
});
