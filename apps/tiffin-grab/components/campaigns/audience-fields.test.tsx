// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AudienceOptions } from "@/lib/relay/audience-options.d1";
import { parseAudienceValue } from "@/lib/relay/audience-value";
import { audienceSlot, type CountAudience } from "./audience-fields";

afterEach(cleanup);

const OPTIONS: AudienceOptions = {
  lists: [
    { id: "ctl_nov", name: "Customer List - 27th Nov", size: 470, createdAt: Date.UTC(2026, 10, 27) },
    { id: "ctl_monks", name: "FoodMonksMailPart1", size: 1000, createdAt: Date.UTC(2026, 8, 15) },
  ],
  groups: [{ id: "cgg_coins", name: "Coins 2026-11-01", size: 71 }],
};

const setup = ({ value = null as string | null, readOnly = false, options = OPTIONS, count = vi.fn<CountAudience>(async () => 906) } = {}) => {
  const onChange = vi.fn();
  render(<>{audienceSlot(options, count).render({ value, onChange, readOnly })}</>);
  const last = () => parseAudienceValue(onChange.mock.lastCall![0] as string | null);
  return { onChange, last, count };
};

const tick = (name: string) => fireEvent.click(screen.getByRole("checkbox", { name }));

describe("audienceSlot", () => {
  it("lists every source with nothing chosen", () => {
    setup();
    for (const name of ["Active customers", "A segment of customers", "Customer List - 27th Nov", "FoodMonksMailPart1", "Coins 2026-11-01"]) {
      expect(screen.getByRole("checkbox", { name })).not.toBeChecked();
    }
    expect(screen.getByText("470")).toBeInTheDocument();
  });

  it("holds several sources at once", () => {
    const { last } = setup();
    tick("Customer List - 27th Nov");
    tick("FoodMonksMailPart1");
    tick("Coins 2026-11-01");
    tick("Active customers");
    expect(last()).toMatchObject({ active: true, lists: ["ctl_nov", "ctl_monks"], groups: ["cgg_coins"] });
    tick("FoodMonksMailPart1");
    expect(last().lists).toEqual(["ctl_nov"]);
  });

  it("returns null once the last source is unticked", () => {
    const { onChange } = setup();
    tick("Active customers");
    tick("Active customers");
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it("selects every list the search shows, keeping ones already ticked", () => {
    const { last } = setup();
    tick("FoodMonksMailPart1");
    fireEvent.change(screen.getByRole("searchbox", { name: "Search lists and groups" }), { target: { value: "nov" } });
    expect(screen.queryByRole("checkbox", { name: "FoodMonksMailPart1" })).not.toBeInTheDocument();
    tick("Select all lists");
    expect(last().lists).toEqual(["ctl_monks", "ctl_nov"]);
    tick("Select all lists");
    expect(last().lists).toEqual(["ctl_monks"]);
  });

  it("shows the newest eight lists and any ticked one until asked for the rest", () => {
    const lists = Array.from({ length: 11 }, (_, i) => ({ id: `ctl_${i}`, name: `List ${i}`, size: i, createdAt: 0 }));
    setup({ value: 'mix:{"l":["ctl_10"]}', options: { lists, groups: [] } });
    expect(screen.getByRole("checkbox", { name: "List 7" })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "List 8" })).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "List 10" })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Show all 11 lists" }));
    expect(screen.getByRole("checkbox", { name: "List 8" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show fewer" }));
    expect(screen.queryByRole("checkbox", { name: "List 8" })).not.toBeInTheDocument();
  });

  it("builds a segment from its fields", () => {
    const { last } = setup();
    tick("A segment of customers");
    fireEvent.change(screen.getByLabelText("Minimum orders"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("Minimum total spend"), { target: { value: "40" } });
    expect(last().segment).toEqual({ minOrderCount: 2, minTotalSpend: 40 });
    tick("A segment of customers");
    expect(screen.queryByLabelText("Minimum orders")).not.toBeInTheDocument();
  });

  it("shows what a campaign saved earlier holds", () => {
    setup({ value: 'mix:{"l":["ctl_nov"],"s":{"minOrderCount":3}}' });
    expect(screen.getByRole("checkbox", { name: "Customer List - 27th Nov" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "A segment of customers" })).toBeChecked();
    expect(screen.getByLabelText("Minimum orders")).toHaveValue("3");
    cleanup();
    setup({ value: "group:cgg_coins" });
    expect(screen.getByRole("checkbox", { name: "Coins 2026-11-01" })).toBeChecked();
  });

  it("says how many people the choice reaches", async () => {
    const { count } = setup({ value: "active_customers" });
    expect(await screen.findByText("About 906 people")).toBeInTheDocument();
    expect(count).toHaveBeenCalledWith('mix:{"a":1}');
  });

  it("offers another try when the count fails", async () => {
    const count = vi.fn<CountAudience>().mockRejectedValueOnce(new Error("down")).mockResolvedValue(5);
    setup({ value: "active_customers", count });
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("About 5 people")).toBeInTheDocument();
  });

  it("points to the import page when there are no saved lists", () => {
    setup({ options: { lists: [], groups: [] } });
    expect(screen.getByRole("link", { name: "Import a list" })).toHaveAttribute("href", "/dashboard/notifications/contact-lists/import");
  });

  it("points to customer groups when there are none", () => {
    setup({ options: { lists: OPTIONS.lists, groups: [] } });
    expect(screen.getByRole("link", { name: "Create a group" })).toHaveAttribute("href", "/dashboard/customer-groups");
  });

  it("announces that it is counting", () => {
    setup({ value: "active_customers", count: vi.fn<CountAudience>(() => new Promise(() => {})) });
    expect(screen.getByRole("status", { name: "Counting people" })).toBeInTheDocument();
  });

  it("changes nothing when the campaign can no longer be edited", () => {
    setup({ value: "active_customers", readOnly: true });
    expect(screen.getByRole("checkbox", { name: "Active customers" })).toHaveAttribute("aria-disabled", "true");
  });
});
