// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WeeklyMenu } from "../weekly-menu";
import type { MenuDay } from "@/lib/menu/customer-week";

vi.mock("@foundry/design-system/timezone-provider", () => ({ useTimezone: () => "America/Toronto" }));

afterEach(cleanup);

const week: MenuDay = {
  date: "2026-10-18",
  groups: [{ key: "meals", label: "Meals", dishes: [{ name: "Pesto Bowl", nonVeg: false, popular: true }] }],
  mine: "pick",
  cutoffAt: Date.now() + 86_400_000,
};

describe("weekly menu of a meal week", () => {
  it("lists the dishes without a day bar, day heading or day action", () => {
    render(<WeeklyMenu days={[week]} plan={null} legend={[]} initial={week.date} today="2026-10-20" wholeWeek />);
    expect(screen.getByText("Pesto Bowl")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Day" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Sunday" })).toBeNull();
    expect(screen.queryByRole("link", { name: /Pick meals/ })).toBeNull();
    expect(screen.queryByText("Popular this week")).toBeNull();
  });
  it.each([["pick", true], [null, false], ["locked", false]] as const)("a meal week offers Choose meals only with an open delivery (%s)", (mine, shown) => {
    render(<WeeklyMenu days={[{ ...week, mine }]} plan={null} legend={[]} initial={week.date} today="2026-10-20" wholeWeek />);
    const link = screen.queryByRole("link", { name: "Choose meals" });
    if (shown) expect(link).toHaveAttribute("href", "/me/deliveries");
    else expect(link).toBeNull();
  });
  it("a one-day list without wholeWeek keeps the day bar", () => {
    render(<WeeklyMenu days={[week]} plan={null} legend={[]} initial={week.date} today="2026-10-20" />);
    expect(screen.getByRole("group", { name: "Day" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Sunday" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Choose meals" })).toBeNull();
  });
});
