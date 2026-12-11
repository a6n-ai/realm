// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { CatalogIndexView } from "../catalog-index-view";

afterEach(cleanup);
const search = (value: string) => fireEvent.change(screen.getByPlaceholderText("Search catalog"), { target: { value } });

it("filters the catalog rows by name or description, dropping empty groups", () => {
  render(<CatalogIndexView />);
  search("swap");
  expect(screen.getByText("Swap Rules")).toBeInTheDocument();
  expect(screen.queryByText("Meal sizes")).not.toBeInTheDocument();
  expect(screen.queryByText("Menu")).not.toBeInTheDocument();
  search("money off");
  expect(screen.getByText("Discounts")).toBeInTheDocument();
});

it("says so when nothing matches and clears", () => {
  render(<CatalogIndexView />);
  search("zzz");
  expect(screen.getByText('Nothing matches "zzz".')).toBeInTheDocument();
  // The search box has its own clear button; this is the empty state's.
  fireEvent.click(screen.getAllByRole("button", { name: "Clear search" }).at(-1)!);
  expect(screen.getByText("Swap Rules")).toBeInTheDocument();
});
