// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ModeSwitch } from "../mode-switch";
import { cancelWash } from "../mode-wash";

const refresh = vi.fn();
const replace = vi.fn();
vi.mock("@/lib/web/navigation", () => ({ useRouter: () => ({ refresh, replace }) }));
const setMode = vi.fn();
vi.mock("@/lib/mode/actions", () => ({ setMode: (...a: unknown[]) => setMode(...a) }));

const health = () => screen.getByRole("switch", { name: "Health" });
const wash = () => document.querySelector("[data-mode-wash]");
const never = () => setMode.mockReturnValue(new Promise(() => {}));
const resolves = () => setMode.mockResolvedValue(undefined);

describe("ModeSwitch", () => {
  afterEach(() => { cleanup(); cancelWash(); vi.resetAllMocks(); });

  it("is a switch named Health", () => {
    render(<ModeSwitch mode="tiffin" />);
    expect(health()).toHaveAttribute("aria-checked", "false");
  });

  it("moves on tap before the server answers", () => {
    never();
    render(<ModeSwitch mode="tiffin" />);
    fireEvent.click(health());
    expect(health()).toHaveAttribute("aria-checked", "true");
    expect(health()).not.toBeDisabled();
    expect(setMode).toHaveBeenCalledWith("healthy");
    expect(wash()).not.toBeNull();
  });

  it("refreshes after setMode", async () => {
    resolves();
    render(<ModeSwitch mode="tiffin" />);
    fireEvent.click(health());
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(setMode.mock.invocationCallOrder[0]).toBeLessThan(refresh.mock.invocationCallOrder[0]!);
  });

  it("with hrefFor it replaces the URL", async () => {
    resolves();
    render(<ModeSwitch mode="tiffin" hrefFor={(m) => `/subscribe?mode=${m}`} />);
    fireEvent.click(health());
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/subscribe?mode=healthy"));
    expect(refresh).not.toHaveBeenCalled();
  });

  it("runs onPick before setMode", () => {
    never();
    const onPick = vi.fn();
    render(<ModeSwitch mode="tiffin" onPick={onPick} />);
    fireEvent.click(health());
    expect(onPick).toHaveBeenCalledWith("healthy");
    expect(onPick.mock.invocationCallOrder[0]).toBeLessThan(setMode.mock.invocationCallOrder[0]!);
  });

  it("asks first when ask is set", async () => {
    never();
    render(<ModeSwitch mode="tiffin" ask />);
    fireEvent.click(health());
    expect(screen.getByRole("dialog", { name: "Switch to Health plans?" })).toHaveTextContent("Your choices so far will be cleared.");
    expect(health()).toHaveAttribute("aria-checked", "false");
    expect(setMode).not.toHaveBeenCalled();
    expect(wash()).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Keep this plan" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(health()).toHaveAttribute("aria-checked", "false");

    fireEvent.click(health());
    fireEvent.click(screen.getByRole("button", { name: "Switch" }));
    expect(setMode).toHaveBeenCalledWith("healthy");
    expect(health()).toHaveAttribute("aria-checked", "true");
    expect(wash()).not.toBeNull();
  });

  it("a failed switch moves back", async () => {
    setMode.mockRejectedValue(new Error("offline"));
    render(<ModeSwitch mode="tiffin" />);
    fireEvent.click(health());
    await waitFor(() => expect(health()).toHaveAttribute("aria-checked", "false"));
    expect(wash()).toBeNull();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("tapping back before the server answers leaves no wash, and only the last tap navigates", async () => {
    const done: (() => void)[] = [];
    setMode.mockImplementation(() => new Promise<void>((r) => done.push(r)));
    render(<ModeSwitch mode="tiffin" hrefFor={(m) => `/x?mode=${m}`} />);
    fireEvent.click(health());
    fireEvent.click(health());
    expect(health()).toHaveAttribute("aria-checked", "false");
    expect(setMode).toHaveBeenLastCalledWith("tiffin");
    expect(wash()).toBeNull();
    await act(async () => done.forEach((r) => r()));
    expect(replace.mock.calls).toEqual([["/x?mode=tiffin"]]);
  });

  it("follows and announces the mode the page has", () => {
    const { rerender } = render(<ModeSwitch mode="tiffin" />);
    expect(screen.getByText("Indian plans")).toHaveAttribute("aria-live", "polite");
    rerender(<ModeSwitch mode="healthy" />);
    expect(screen.getByText("Health plans")).toHaveAttribute("aria-live", "polite");
    expect(health()).toHaveAttribute("aria-checked", "true");
  });

  it("drops the wash once the page has the new mode", () => {
    never();
    const { rerender } = render(<ModeSwitch mode="tiffin" />);
    fireEvent.click(health());
    rerender(<ModeSwitch mode="healthy" />);
    expect(wash()).toBeNull();
  });
});
