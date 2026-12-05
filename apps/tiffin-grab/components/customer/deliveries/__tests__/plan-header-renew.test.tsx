// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { PlanHeader } from "../plan-header";

afterEach(cleanup);

const sub = { displayStatus: "active", mealSizeName: "4 Item Thali", tagLabel: "Non-veg", planName: "Non-veg" } as unknown as Parameters<typeof PlanHeader>[0]["sub"];
const counts = { remaining: 3, total: 20 } as unknown as Parameters<typeof PlanHeader>[0]["counts"];

describe("PlanHeader renew", () => {
  it("offers Renew plan within a week of the last tiffin", () => {
    render(<PlanHeader sub={sub} counts={counts} renew={7} />);
    expect(screen.getByRole("link", { name: "Renew plan" })).toHaveAttribute("href", "/me/renew");
  });

  it("keeps it in the More drawer further out", () => {
    render(<PlanHeader sub={sub} counts={counts} renew={8} />);
    expect(screen.queryByRole("link", { name: "Renew plan" })).not.toBeInTheDocument();
  });
});

describe("PlanHeader in a line of renewals", () => {
  it("says it renewed instead of offering Renew", () => {
    render(<PlanHeader sub={sub} counts={counts} renew={3} renewal="Renewed · next plan starts Nov 2" />);
    expect(screen.queryByRole("link", { name: "Renew plan" })).not.toBeInTheDocument();
    expect(screen.getByTestId("plan-renewal")).toHaveTextContent("Renewed · next plan starts Nov 2");
  });
});

describe("PlanHeader of a meal plan", () => {
  it("a meal plan counts meals and its last delivery", () => {
    render(<PlanHeader sub={{ ...sub, ordering: "quantity" }} counts={counts} renew={3} />);
    expect(screen.getByTestId("plan-renewal")).toHaveTextContent("Last delivery in 3 days");
    expect(screen.getByTestId("plan-summary")).toHaveTextContent("3 of 20 meals left");
  });
});

describe("PlanHeader last tiffin line", () => {
  it.each([[0, "Last tiffin today"], [1, "Last tiffin tomorrow"], [3, "Last tiffin in 3 days"]])("renew=%i reads %s, Renew still offered", (renew, text) => {
    render(<PlanHeader sub={sub} counts={counts} renew={renew} />);
    expect(screen.getByTestId("plan-renewal")).toHaveTextContent(text);
    expect(screen.getByRole("link", { name: "Renew plan" })).toBeInTheDocument();
  });
});
