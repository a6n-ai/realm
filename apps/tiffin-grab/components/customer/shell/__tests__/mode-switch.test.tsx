// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ModeSwitch } from "../mode-switch";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
const setMode = vi.fn().mockResolvedValue(undefined);
vi.mock("@/lib/mode/actions", () => ({ setMode: (...a: unknown[]) => setMode(...a) }));

describe("ModeSwitch", () => {
  afterEach(() => { cleanup(); vi.clearAllMocks(); });

  it("pins the shell switch", async () => {
    render(<ModeSwitch mode="tiffin" />);
    expect(screen.getByRole("radiogroup", { name: "Plan type" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Indian" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "Health" })).toHaveAttribute("aria-checked", "false");

    fireEvent.click(screen.getByRole("radio", { name: "Health" }));
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(setMode).toHaveBeenCalledWith("healthy");
    expect(setMode.mock.invocationCallOrder[0]).toBeLessThan(refresh.mock.invocationCallOrder[0]!);
  });

  it("moves with arrow keys", async () => {
    render(<ModeSwitch mode="tiffin" />);
    const indian = screen.getByRole("radio", { name: "Indian" });
    indian.focus();
    fireEvent.keyDown(indian, { key: "ArrowRight" });
    await waitFor(() => expect(setMode).toHaveBeenCalledWith("healthy"));
    expect(screen.getByRole("radio", { name: "Health" })).toHaveFocus();
  });

  it("wraps with ArrowLeft and runs onPick before setMode", async () => {
    const onPick = vi.fn();
    render(<ModeSwitch mode="tiffin" onPick={onPick} />);
    const indian = screen.getByRole("radio", { name: "Indian" });
    fireEvent.keyDown(indian, { key: "ArrowLeft" });
    await waitFor(() => expect(setMode).toHaveBeenCalledWith("healthy"));
    expect(onPick).toHaveBeenCalledWith("healthy");
    expect(onPick.mock.invocationCallOrder[0]).toBeLessThan(setMode.mock.invocationCallOrder[0]!);
  });

  it("announces the mode", () => {
    const { rerender } = render(<ModeSwitch mode="tiffin" />);
    expect(screen.getByText("Indian plans")).toHaveAttribute("aria-live", "polite");
    rerender(<ModeSwitch mode="healthy" />);
    expect(screen.getByText("Health plans")).toHaveAttribute("aria-live", "polite");
    expect(screen.getByRole("radio", { name: "Health" })).toHaveAttribute("tabindex", "0");
    expect(screen.getByRole("radio", { name: "Indian" })).toHaveAttribute("tabindex", "-1");
  });
});
