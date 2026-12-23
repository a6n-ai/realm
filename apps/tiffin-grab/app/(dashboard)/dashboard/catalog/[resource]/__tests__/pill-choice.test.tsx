// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PillChoice } from "../pill-choice";

afterEach(cleanup);
const opts = [{ value: "veg", label: "Veg" }, { value: "nonveg", label: "Non-veg" }, { value: "healthy", label: "Healthy" }];

it("renders a radiogroup with one radio per food category and selects on click", () => {
  const onChange = vi.fn();
  render(<PillChoice label="Food category" options={opts} value="veg" onChange={onChange} />);
  expect(screen.getByRole("radiogroup", { name: "Food category" })).toBeInTheDocument();
  expect(screen.getAllByRole("radio")).toHaveLength(3);
  expect(screen.getByRole("radio", { name: "Veg" })).toHaveAttribute("aria-checked", "true");
  fireEvent.click(screen.getByRole("radio", { name: "Healthy" }));
  expect(onChange).toHaveBeenCalledWith("healthy");
});

it("readOnly shows only the selected pills, disabled", () => {
  render(<PillChoice label="Food category" options={opts} value={["veg", "healthy"]} readOnly />);
  expect(screen.getAllByRole("radio")).toHaveLength(2);
  expect(screen.getByRole("radio", { name: "Veg" })).toBeDisabled();
});
