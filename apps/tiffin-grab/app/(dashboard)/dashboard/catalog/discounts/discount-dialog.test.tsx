// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

beforeAll(() => {
  HTMLElement.prototype.showPopover = function () {};
  HTMLElement.prototype.hidePopover = function () {};
  Element.prototype.getAnimations = () => [];
  Element.prototype.checkVisibility = () => true;
  Element.prototype.scrollIntoView = function () {};
  document.head.append(
    Object.assign(document.createElement("style"), {
      textContent: "[popover] { display: block !important }",
    })
  );
});

const saveItem = vi.fn().mockResolvedValue({ ok: true });
vi.mock("@/app/(dashboard)/dashboard/catalog/actions", () => ({ saveItem: (...a: unknown[]) => saveItem(...a) }));
vi.mock("@/components/app-currency", () => ({ useAppCurrency: () => "CAD" }));
vi.mock("@/lib/web/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@foundry/ui/use-mobile", () => ({ useIsMobile: () => false }));

import { DiscountDialog } from "./discount-dialog";

const foodCategories = [
  { key: "tiffin", name: "Indian", unit: "tiffin" as const, ordering: "days" as const, active: true },
  { key: "healthy", name: "Health", unit: "meal" as const, ordering: "quantity" as const, active: false },
];
const options = {
  frequencies: [{ publicId: "f1", name: "3 Days/Wk", foodCategory: "tiffin" }, { publicId: "f_h", name: "Sunday", foodCategory: "healthy" }],
  durations: [{ publicId: "u1", weeks: 8 }],
  mealSizes: [{ publicId: "m1", name: "Small", foodCategory: "tiffin" }],
  foodCategories,
};
afterEach(() => { cleanup(); saveItem.mockClear(); });

describe("DiscountDialog", () => {
  it("locks the prefilled target", () => {
    render(<DiscountDialog open onOpenChange={() => {}} prefill={{ kind: "delivery", targetPublicId: "f1", lockTarget: true }} options={options} />);
    expect(screen.getByRole("combobox", { name: "Target" })).toBeDisabled();
    expect(screen.getByRole("combobox", { name: "Applies to" })).toBeDisabled();
  });

  it("rejects out-of-range percent without saving", async () => {
    render(<DiscountDialog open onOpenChange={() => {}} prefill={{ kind: "duration" }} options={options} />);
    fireEvent.change(screen.getByLabelText("Discount %"), { target: { value: "150" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Max 100%")).toBeInTheDocument();
    expect(saveItem).not.toHaveBeenCalled();
  });

  it("saves valid input through saveItem", async () => {
    const onSaved = vi.fn();
    render(<DiscountDialog open onOpenChange={() => {}} onSaved={onSaved} prefill={{ kind: "delivery", targetPublicId: "f1", lockTarget: true }} options={options} />);
    fireEvent.change(screen.getByLabelText("Discount %"), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(saveItem).toHaveBeenCalled());
    expect(saveItem.mock.calls[0][0]).toBe("discounts");
    expect(saveItem.mock.calls[0][1]).toBeNull();
    expect(saveItem.mock.calls[0][2]).toMatchObject({ kind: "delivery", targetId: "f1", percent: "10" });
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
  });

  it("saves a flat $ meal-size discount with percent 0 and no min weeks", async () => {
    render(<DiscountDialog open onOpenChange={() => {}} prefill={{ kind: "meal_size", targetPublicId: "m1", lockTarget: true }} options={options} />);
    expect(screen.queryByLabelText("Min weeks (optional)")).toBeNull();
    fireEvent.click(screen.getByLabelText("Discount unit"));
    fireEvent.click(await screen.findByRole("option", { name: "$" }));
    fireEvent.change(screen.getByLabelText("Discount $ per tiffin"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(saveItem).toHaveBeenCalled());
    expect(saveItem.mock.calls[0][2]).toMatchObject({ kind: "meal_size", targetId: "m1", percent: "0", amount: "2", minWeeks: "" });
  });

  it("shows Min eating days for delivery only and sends it", async () => {
    render(<DiscountDialog open onOpenChange={() => {}} prefill={{ kind: "delivery", targetPublicId: "f1", lockTarget: true }} options={options} />);
    fireEvent.change(screen.getByLabelText("Discount %"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("Min eating days (optional)"), { target: { value: "4" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(saveItem).toHaveBeenCalled());
    expect(saveItem.mock.calls[0][2]).toMatchObject({ kind: "delivery", minEatingDays: "4" });
  });

  it("offers the meal tier only for a meal category", () => {
    render(<DiscountDialog open onOpenChange={() => {}} prefill={{ kind: "duration" }} options={options} />);
    expect(screen.queryByLabelText(/^Min tiffins in the plan/)).toBeNull();
  });

  it("hides Min eating days for duration", () => {
    render(<DiscountDialog open onOpenChange={() => {}} prefill={{ kind: "duration" }} options={options} />);
    expect(screen.queryByLabelText("Min eating days (optional)")).toBeNull();
  });

  it("defaults to the target's category and sends it with the meal tier", async () => {
    render(<DiscountDialog open onOpenChange={() => {}} prefill={{ kind: "delivery", targetPublicId: "f_h", lockTarget: true }} options={options} />);
    expect(screen.getByRole("combobox", { name: "Food category" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Discount %"), { target: { value: "6" } });
    fireEvent.change(screen.getByLabelText("Min meals in the plan (optional)"), { target: { value: "40" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(saveItem).toHaveBeenCalled());
    expect(saveItem.mock.calls[0][2]).toMatchObject({ kind: "delivery", targetId: "f_h", foodCategory: "healthy", minTiffins: "40", minEatingDays: "" });
  });

  it("lists only the chosen category's delivery options and hides eating days for meals", async () => {
    render(<DiscountDialog open onOpenChange={() => {}} prefill={{ kind: "delivery" }} options={options} />);
    expect(screen.getByLabelText("Min eating days (optional)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("combobox", { name: "Food category" }));
    fireEvent.click(await screen.findByRole("option", { name: "Health (inactive)" }));
    expect(screen.queryByLabelText("Min eating days (optional)")).toBeNull();
    fireEvent.click(screen.getByRole("combobox", { name: "Target" }));
    expect(await screen.findByRole("option", { name: "Sunday" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "3 Days/Wk" })).toBeNull();
  });

  it("editing keeps the row's own category", async () => {
    const discount = { publicId: "d9", name: "Health weeks", kind: "duration" as const, targetPublicId: null, percent: 6, amount: null, minWeeks: null, minEatingDays: null, minTiffins: 40, foodCategory: "healthy", startsAt: "", endsAt: "", active: true, startsAtMs: null, endsAtMs: null };
    render(<DiscountDialog open onOpenChange={() => {}} discount={discount} options={options} />);
    expect(screen.getByLabelText("Min meals in the plan (optional)")).toHaveValue(40);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(saveItem).toHaveBeenCalled());
    expect(saveItem.mock.calls[0][1]).toBe("d9");
    expect(saveItem.mock.calls[0][2]).toMatchObject({ foodCategory: "healthy", minTiffins: "40" });
  });
});
