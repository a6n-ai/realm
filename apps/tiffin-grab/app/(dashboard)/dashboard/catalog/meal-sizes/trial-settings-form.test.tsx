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
  document.head.append(Object.assign(document.createElement("style"), { textContent: "[popover] { display: block !important }" }));
});

const saveTrialSettings = vi.fn().mockResolvedValue({ ok: true });
vi.mock("./actions", () => ({ saveTrialSettings: (...a: unknown[]) => saveTrialSettings(...a) }));
vi.mock("@/lib/web/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { TrialSettingsForm } from "./trial-settings-form";

afterEach(() => { cleanup(); saveTrialSettings.mockClear(); });

describe("TrialSettingsForm", () => {
  it("a meal category labels limits in meals, caps at the weekly max and sends the category", async () => {
    render(
      <TrialSettingsForm
        category={{ key: "healthy", name: "Health", active: false, unit: "meal", ordering: "quantity", weeklyMax: 14 }}
        value={{ frequencyKey: "sun", weekdays: ["sun"], maxDays: 6, minUnits: 2 }}
        frequencies={[{ key: "sun", name: "Sunday", weekdays: ["sun"] }]}
      />,
    );
    expect(screen.getByText("Health (inactive)")).toBeInTheDocument();
    expect(screen.getByText(/The customer picks how many meals, between min and max/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("combobox", { name: "Max meals" }));
    expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toContain("14 meals");
    expect(screen.queryByRole("option", { name: "15 meals" })).toBeNull();
    fireEvent.click(screen.getByRole("option", { name: "8 meals" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(saveTrialSettings).toHaveBeenCalled());
    expect(saveTrialSettings).toHaveBeenCalledWith("healthy", { frequencyKey: "sun", maxDays: 8, minUnits: 2 });
  });

  it("the Indian form keeps its 5-day cap and day labels", async () => {
    render(
      <TrialSettingsForm
        category={{ key: "tiffin", name: "Indian", active: true, unit: "tiffin", ordering: "days", weeklyMax: 7 }}
        value={{ frequencyKey: "5_day", weekdays: ["mon", "tue", "wed", "thu", "fri"], maxDays: 3, minUnits: null }}
        frequencies={[{ key: "5_day", name: "5 day", weekdays: ["mon", "tue", "wed", "thu", "fri"] }]}
      />,
    );
    expect(screen.getByText("Indian")).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: /^Min / })).toBeNull();
    fireEvent.click(screen.getByRole("combobox", { name: "Max days" }));
    expect(await screen.findByRole("option", { name: "5 days" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "6 days" })).toBeNull();
    fireEvent.click(screen.getByRole("option", { name: "2 days" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(saveTrialSettings).toHaveBeenCalled());
    expect(saveTrialSettings).toHaveBeenCalledWith("tiffin", { frequencyKey: "5_day", maxDays: 2, minUnits: null });
  });

  it("a category with no delivery option says so and links to the options", () => {
    render(
      <TrialSettingsForm
        category={{ key: "healthy", name: "Health", active: false, unit: "meal", ordering: "quantity", weeklyMax: 14 }}
        value={{ frequencyKey: null, weekdays: [], maxDays: null, minUnits: null }}
        frequencies={[]}
      />,
    );
    expect(screen.getByText("Add a delivery option for Health first")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /delivery options/i })).toHaveAttribute("href", "/dashboard/catalog/delivery-frequencies");
  });
});
