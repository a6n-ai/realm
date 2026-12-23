// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DraftDishPick } from "@/lib/orders/ordering";
import { setDishPick } from "@/lib/health-form/meal-form";
import { StepDishes } from "../step-dishes";

const dishes = [
  { publicId: "d1", name: "Dish one", planKey: "healthy", photo: "https://files.example/a.webp", blurb: "Grilled chicken, rice.", facts: ["620 kcal · 40 g protein · 81 g carbs · 13 g fat"] },
  { publicId: "d2", name: "Dish two", planKey: "healthy", photo: null, blurb: "", facts: [] },
];
const offered = [
  { delivery: 0, date: "2026-12-13", units: 2, dishes },
  { delivery: 1, date: "2026-12-20", units: 2, dishes },
];

function Harness({ onPick = () => {}, onSkip = () => {} }: { onPick?: (d: number, id: string, q: number) => void; onSkip?: () => void }) {
  const [picks, setPicks] = useState<DraftDishPick[]>([]);
  return (
    <StepDishes
      offered={offered}
      picks={picks}
      onPick={(d, id, q) => { onPick(d, id, q); setPicks((p) => setDishPick(p, d, id, q)); }}
      onSkip={onSkip}
    />
  );
}

const button = (name: string) => screen.getByRole("button", { name });
const selected = () => screen.getByRole("tab", { selected: true });

describe("StepDishes", () => {
  afterEach(cleanup);

  it("has one tab per delivery with its count", () => {
    render(<Harness />);
    expect(screen.getAllByRole("tab")).toHaveLength(2);
    expect(selected()).toHaveAccessibleName("Sun, Dec 13 · 0 of 2 meals");
    expect(screen.getByRole("tabpanel")).toHaveAccessibleName("Sun, Dec 13 · 0 of 2 meals");
  });

  it("turns Add into a stepper and stops at the delivery's meals", () => {
    const onPick = vi.fn();
    render(<Harness onPick={onPick} />);
    fireEvent.click(button("Add Dish one"));
    expect(onPick).toHaveBeenLastCalledWith(0, "d1", 1);
    expect(button("Increase Dish one")).toHaveFocus();
    expect(screen.getByText("1 of 2 chosen")).toBeInTheDocument();
    expect(selected()).toHaveAccessibleName("Sun, Dec 13 · 1 of 2 meals");
    fireEvent.click(button("Increase Dish one"));
    expect(button("Add Dish two")).toHaveAttribute("aria-disabled", "true");
    onPick.mockClear();
    fireEvent.click(button("Add Dish two"));
    expect(onPick).not.toHaveBeenCalled();
    expect(button("Next delivery")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Choose for me" })).toBeNull();
  });

  it("fills a tray slot for each meal chosen, and says what is left", () => {
    const { container } = render(<Harness />);
    const slots = () => [...container.querySelectorAll('[data-slot="dish-tray"] > span')];
    expect(slots()).toHaveLength(2);
    expect(slots().filter((s) => s.hasAttribute("data-filled"))).toHaveLength(0);
    expect(container.querySelector('[data-slot="dish-tray"]')).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByText("2 to go")).toBeInTheDocument();
    fireEvent.click(button("Add Dish one"));
    expect(slots()[0]!.querySelector("img")).toHaveAttribute("src", "https://files.example/a.webp");
    expect(slots()[1]).not.toHaveAttribute("data-filled");
    fireEvent.click(button("Add Dish two"));
    expect(slots().filter((s) => s.hasAttribute("data-filled"))).toHaveLength(2);
    expect(screen.getByText("all set")).toBeInTheDocument();
  });

  it("brings Add back when a dish returns to zero", () => {
    render(<Harness />);
    fireEvent.click(button("Add Dish one"));
    fireEvent.click(button("Decrease Dish one"));
    expect(button("Add Dish one")).toHaveFocus();
  });

  it("moves on with Choose for me without picking", () => {
    const onPick = vi.fn();
    render(<Harness onPick={onPick} />);
    fireEvent.click(button("Choose for me"));
    expect(selected()).toHaveAccessibleName("Sun, Dec 20 · 0 of 2 meals");
    expect(selected()).toHaveFocus();
    expect(onPick).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Choose for me" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Next delivery" })).toBeNull();
  });

  it("keeps each delivery's picks on its own tab", () => {
    const onPick = vi.fn();
    render(<Harness onPick={onPick} />);
    fireEvent.click(button("Add Dish one"));
    fireEvent.click(screen.getByRole("tab", { name: /Dec 20/ }));
    fireEvent.click(button("Add Dish one"));
    expect(onPick).toHaveBeenLastCalledWith(1, "d1", 1);
    expect(screen.getByRole("tab", { name: /Dec 13/ })).toHaveAccessibleName("Sun, Dec 13 · 1 of 2 meals");
  });

  it("shows a plain placeholder for a missing photo and no gap for a missing blurb", () => {
    render(<Harness />);
    const [one, two] = screen.getAllByRole("listitem");
    expect(one!.querySelector("img")).toHaveAttribute("src", "https://files.example/a.webp");
    expect(one).toHaveTextContent("Grilled chicken, rice.");
    expect(one).toHaveTextContent("620 kcal · 40 g protein");
    expect(two!.querySelector("img")).toBeNull();
    expect(two!.querySelectorAll('[data-slot="dish-photo-placeholder"]')).toHaveLength(1);
    expect([...two!.querySelectorAll("p")].filter((p) => p.textContent === "")).toHaveLength(0);
  });

  it("skips to checkout without choosing", () => {
    const onSkip = vi.fn();
    render(<Harness onSkip={onSkip} />);
    fireEvent.click(button("Skip, choose later"));
    expect(onSkip).toHaveBeenCalledTimes(1);
  });
});
