// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useForm } from "react-hook-form";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Form } from "@foundry/ui/form";
import { PlanInterestFields } from "../plan-interest-fields";

afterEach(cleanup);

const catalog = {
  plans: [{ key: "veg", name: "Veg" }],
  mealSizes: [{ id: "std", name: "Standard", diet: "veg" }],
  frequencies: [{ key: "weekdays", name: "Weekdays", weekdays: ["mon", "tue", "wed", "thu", "fri"] }],
};

const mealCatalog = {
  plans: [
    { key: "veg", name: "Veg", foodCategory: "tiffin" },
    { key: "health", name: "Healthy", foodCategory: "healthy" },
  ],
  mealSizes: [
    { id: "std", name: "Standard", diet: "veg" },
    { id: "reg", name: "Regular", diet: "health" },
  ],
  foodCategories: [
    { key: "tiffin", ordering: "days" as const },
    { key: "healthy", ordering: "quantity" as const },
  ],
};

function Harness({ cat = catalog, plan = "veg", meal = "std", onChange = vi.fn() }: { cat?: typeof catalog | typeof mealCatalog; plan?: string; meal?: string; onChange?: (p: object) => void }) {
  const form = useForm();
  return (
    <Form {...form}>
      <PlanInterestFields catalog={cat} zones={[]} values={{ planInterest: plan, mealSizeInterest: meal }} onChange={onChange} />
    </Form>
  );
}

describe("PlanInterestFields", () => {
  it("shows eating days and persons for an Indian plan", () => {
    render(<Harness />);
    expect(screen.getByRole("group", { name: "Eating days" })).toBeInTheDocument();
    expect(screen.getByText("Persons")).toBeInTheDocument();
  });
  it("hides eating days and persons for a meal plan", () => {
    render(<Harness cat={mealCatalog} plan="health" meal="reg" />);
    expect(screen.queryByRole("group", { name: "Eating days" })).toBeNull();
    expect(screen.queryByText("Persons")).toBeNull();
  });
  it("clears eating days and persons when a meal plan is picked", () => {
    const onChange = vi.fn();
    render(<Harness cat={mealCatalog} onChange={onChange} />);
    fireEvent.click(screen.getByRole("radio", { name: "Healthy" }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ planInterest: "health", eatingDaysInterest: [], personsInterest: "" }));
  });
  it("keeps eating days and persons for an Indian plan in a catalog with meal categories", () => {
    render(<Harness cat={mealCatalog} />);
    expect(screen.getByRole("group", { name: "Eating days" })).toBeInTheDocument();
    expect(screen.getByText("Persons")).toBeInTheDocument();
  });
});
