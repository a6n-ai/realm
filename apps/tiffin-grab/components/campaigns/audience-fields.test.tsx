// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/(dashboard)/dashboard/customer-groups/group-picker", () => ({
  GroupPicker: ({ value, onChange }: { value: { name: string } | null; onChange: (g: { publicId: string; name: string; memberCount: number }) => void }) => (
    <button type="button" onClick={() => onChange({ publicId: "grp_9", name: "Regulars", memberCount: 12 })}>
      {value ? value.name : "Pick a group"}
    </button>
  ),
}));

import { audienceSlot } from "./audience-fields";

afterEach(cleanup);

const setup = (value: string | null, readOnly = false) => {
  const onChange = vi.fn();
  render(<>{audienceSlot.render({ value, onChange, readOnly })}</>);
  return onChange;
};

describe("audienceSlot", () => {
  it("offers three audiences and none chosen yet", () => {
    setup(null);
    expect(screen.getByLabelText("Active customers")).not.toBeChecked();
    expect(screen.getByLabelText("A customer group")).not.toBeChecked();
    expect(screen.getByLabelText("A segment of customers")).not.toBeChecked();
  });

  it("returns active_customers", () => {
    const onChange = setup(null);
    fireEvent.click(screen.getByLabelText("Active customers"));
    expect(onChange).toHaveBeenCalledWith("active_customers");
  });

  it("returns group:<publicId> once a group is picked, and nothing before", () => {
    const onChange = setup(null);
    fireEvent.click(screen.getByLabelText("A customer group"));
    expect(onChange).toHaveBeenLastCalledWith(null);
    fireEvent.click(screen.getByRole("button", { name: "Pick a group" }));
    expect(onChange).toHaveBeenLastCalledWith("group:grp_9");
  });

  it("shows a saved group and a saved segment when editing", () => {
    setup("segment:{\"minOrderCount\":3}");
    expect(screen.getByLabelText("A segment of customers")).toBeChecked();
    expect(screen.getByLabelText("Minimum orders")).toHaveValue("3");
  });

  it("returns segment:<json> from the segment fields", () => {
    const onChange = setup("segment:{}");
    fireEvent.change(screen.getByLabelText("Minimum orders"), { target: { value: "2" } });
    expect(onChange).toHaveBeenLastCalledWith('segment:{"minOrderCount":2}');
    fireEvent.change(screen.getByLabelText("Minimum total spend"), { target: { value: "40" } });
    expect(onChange).toHaveBeenLastCalledWith('segment:{"minOrderCount":2,"minTotalSpend":40}');
  });

  it("changes nothing when the campaign can no longer be edited", () => {
    setup("active_customers", true);
    expect(screen.getByLabelText("Active customers")).toBeDisabled();
  });
});
