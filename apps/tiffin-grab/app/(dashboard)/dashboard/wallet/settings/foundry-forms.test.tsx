// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WalletCapSettings } from "./foundry-forms";

const { error, saveCap } = vi.hoisted(() => ({ error: vi.fn(), saveCap: vi.fn() }));
vi.mock("@foundry/ui/toast", () => ({ showError: vi.fn(), showFieldErrors: vi.fn(), toast: { error, success: vi.fn() } }));
vi.mock("@foundry/ui/stale-deploy", () => ({ promptReloadIfStale: (e: Error) => e.message === "stale" }));
vi.mock("./actions", () => ({ saveCoinRate: vi.fn(), setWalletCapAction: saveCap }));

afterEach(cleanup);

async function toastedFor(result: () => Promise<unknown>) {
  error.mockClear();
  saveCap.mockImplementationOnce(result);
  render(<WalletCapSettings current={100} />);
  fireEvent.click(screen.getByRole("button", { name: "Save cap" }));
  await waitFor(() => expect(error).toHaveBeenCalled());
  return error.mock.calls[0]![0];
}

describe("wallet save errors on the real forms", () => {
  it("shows a validation message", async () => {
    const message = "maxWalletBalance: Too small";
    expect(await toastedFor(async () => ({ error: message, status: 400 }))).toBe(message);
  });

  it("shows the fallback for a failed fetch", async () => {
    expect(await toastedFor(async () => { throw new TypeError("Failed to fetch"); })).toBe("Couldn't save. Try again.");
  });

  it("shows the reload message", async () => {
    expect(await toastedFor(async () => { throw new Error("stale"); })).toBe(
      "A new version of the app is available. Reload the page and try again.",
    );
  });
});
