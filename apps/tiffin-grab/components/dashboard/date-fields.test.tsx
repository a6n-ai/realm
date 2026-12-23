// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DateInput } from "./date-fields";

beforeAll(() => {
  Element.prototype.getAnimations = () => [];
  Element.prototype.checkVisibility = () => true;
  HTMLElement.prototype.showPopover ??= function () {};
  HTMLElement.prototype.hidePopover ??= function () {};
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("DateInput hover hint", () => {
  it("makes the date button the hint trigger instead of a native title", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { container } = render(<DateInput value="" onChange={() => {}} title="Starts the day after the cutoff" aria-label="Start" />);
    expect(container.querySelector("button[title]")).toBeNull();

    const button = screen.getByRole("button", { name: "Start" });
    await user.hover(button);
    await act(() => vi.advanceTimersByTimeAsync(200));

    const tooltip = document.getElementById(button.getAttribute("aria-describedby")!);
    expect(tooltip?.getAttribute("role")).toBe("tooltip");
    expect(tooltip?.textContent).toContain("Starts the day after the cutoff");
  });
});

describe("DateInput allowed days", () => {
  it("only lets the allowed days be picked", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<DateInput value="" onChange={onChange} allowed={["2026-01-04", "2026-01-11"]} aria-label="Day" />);
    await user.click(screen.getByRole("button", { name: "Day" }));
    const jan5 = document.querySelector('[data-date="2026-01-05"]') ?? screen.getByText("5", { selector: "[data-slot='calendar-day'] *, [data-slot='calendar-day']" });
    await user.click(jan5);
    expect(onChange).not.toHaveBeenCalled();
    await user.click(screen.getByText("11", { selector: "[data-slot='calendar-day'], [data-slot='calendar-day'] *" }));
    expect(onChange).toHaveBeenCalledWith("2026-01-11");
  });
});
