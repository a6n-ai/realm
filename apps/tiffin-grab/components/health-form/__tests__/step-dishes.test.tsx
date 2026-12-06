// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DraftDishPick } from "@/lib/orders/ordering";
import { setDishPick } from "@/lib/health-form/meal-form";
import { StepDishes } from "../step-dishes";

const dishes = [{ publicId: "d1", name: "Dish one", planKey: "healthy" }, { publicId: "d2", name: "Dish two", planKey: "healthy" }];
const offered = [
  { delivery: 0, date: "2026-12-13", units: 4, dishes },
  { delivery: 1, date: "2026-12-20", units: 3, dishes },
];

function Harness({ onPick, onSkip }: { onPick: (d: number, id: string, q: number) => void; onSkip: () => void }) {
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

describe("StepDishes", () => {
  afterEach(cleanup);

  it("lists each delivery with the meals the kitchen will choose until dishes are picked", () => {
    render(<Harness onPick={vi.fn()} onSkip={vi.fn()} />);
    expect(screen.getByText("Sunday, Dec 13 - 4 meals")).toBeInTheDocument();
    expect(screen.getByText("Sunday, Dec 20 - 3 meals")).toBeInTheDocument();
    expect(screen.getByText("We'll choose 4 for you")).toBeInTheDocument();
    expect(screen.getByText("We'll choose 3 for you")).toBeInTheDocument();
  });

  it("raises a dish, counts what is left and stops at the delivery's meals", () => {
    const onPick = vi.fn();
    render(<Harness onPick={onPick} onSkip={vi.fn()} />);
    const up = screen.getAllByRole("button", { name: "Increase Dish one" })[0]!;
    fireEvent.click(up);
    fireEvent.click(up);
    expect(onPick).toHaveBeenLastCalledWith(0, "d1", 2);
    expect(screen.getByText("We'll choose 2 for you")).toBeInTheDocument();
    expect(screen.getByText("We'll choose 3 for you")).toBeInTheDocument();
    fireEvent.click(up);
    fireEvent.click(up);
    expect(up).toHaveAttribute("aria-disabled", "true");
    expect(screen.getAllByRole("button", { name: "Increase Dish two" })[0]).toHaveAttribute("aria-disabled", "true");
    expect(screen.getAllByRole("button", { name: "Increase Dish two" })[1]).not.toHaveAttribute("aria-disabled");
    expect(screen.queryByText("We'll choose 0 for you")).toBeNull();
  });

  it("skips to checkout without choosing", () => {
    const onSkip = vi.fn();
    render(<Harness onPick={vi.fn()} onSkip={onSkip} />);
    fireEvent.click(screen.getByRole("button", { name: "Skip, choose later" }));
    expect(onSkip).toHaveBeenCalledTimes(1);
  });
});
