// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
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

function Harness() {
  const form = useForm();
  return (
    <Form {...form}>
      <PlanInterestFields catalog={catalog} zones={[]} values={{ planInterest: "veg", mealSizeInterest: "std" }} onChange={vi.fn()} />
    </Form>
  );
}

describe("PlanInterestFields", () => {
  it("shows eating days and persons for an Indian plan", () => {
    render(<Harness />);
    expect(screen.getByRole("group", { name: "Eating days" })).toBeInTheDocument();
    expect(screen.getByText("Persons")).toBeInTheDocument();
  });
});
