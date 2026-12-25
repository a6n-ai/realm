// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CoinRateView } from "./coin-rate-view";

const { error, saveCap } = vi.hoisted(() => ({ error: vi.fn(), saveCap: vi.fn() }));
vi.mock("@foundry/ui/toast", () => ({ toast: { error, success: vi.fn() } }));
vi.mock("../actions", () => ({ saveCoinRateAction: vi.fn(), saveWalletCapAction: saveCap }));

afterEach(cleanup);

async function toastedFor(err: Error) {
  error.mockClear();
  saveCap.mockRejectedValueOnce(err);
  render(<CoinRateView currency="CAD" current={{ valuePerCoin: "0.1" }} maxWalletBalance={100} />);
  fireEvent.click(screen.getByRole("button", { name: "Save cap" }));
  await waitFor(() => expect(error).toHaveBeenCalled());
  return error.mock.calls[0]![0];
}

describe("wallet save errors on the real forms", () => {
  // Over the server boundary only the message survives.
  it("shows a validation message", async () => {
    expect(await toastedFor(new Error("App settings are not initialized."))).toBe("App settings are not initialized.");
  });

  it("shows the fallback for a failed fetch", async () => {
    expect(await toastedFor(new TypeError("Failed to fetch"))).toBe("Couldn't save. Try again.");
  });
});
