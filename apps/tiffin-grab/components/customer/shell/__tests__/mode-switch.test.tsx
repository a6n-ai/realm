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
});
