// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MealCounts } from "../trip-parts";

afterEach(cleanup);

const dish = (name: string, chosen: number, auto: number) => ({ dishPublicId: name, name, chosen, auto });
const meals = (...dishes: ReturnType<typeof dish>[]) => ({ state: "calculated" as const, units: 7, dishes });

describe("MealCounts", () => {
  it("lists dishes with meals and marks the ones we pick", () => {
    render(<MealCounts meals={meals(dish("Fx Meal 0", 2, 1), dish("Fx Meal 1", 0, 0))} />);
    expect(screen.getByRole("list", { name: "Meals" })).toHaveTextContent("Fx Meal 0 ×3");
    expect(screen.getByText("1 picked for you")).toBeInTheDocument();
    expect(screen.queryByText(/Fx Meal 1/)).toBeNull();
  });
  it("marks automatic meals for staff", () => {
    render(<MealCounts staff meals={meals(dish("Fx Meal 0", 2, 1))} />);
    expect(screen.getByText("1 auto")).toBeInTheDocument();
  });
  it("renders nothing when no dish has meals", () => {
    const { container } = render(<MealCounts meals={meals(dish("Fx Meal 0", 0, 0))} />);
    expect(container).toBeEmptyDOMElement();
  });
});
