// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CutoffChangeDialog } from "../cutoff-change-dialog";

const createCutoffChangeAction = vi.hoisted(() => vi.fn(async () => ({ ok: true, message: "saved" })));
vi.mock("../actions", () => ({ createCutoffChangeAction }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
// Phones use the native date field, which is the one a test can type into.
vi.mock("@foundry/ui/use-mobile", () => ({ useIsMobile: () => true }));

beforeEach(() => createCutoffChangeAction.mockClear());
afterEach(cleanup);

const type = (label: string, value: string) => act(() => void fireEvent.change(screen.getByLabelText(label), { target: { value } }));

async function open() {
  render(<CutoffChangeDialog today="2026-12-08" />);
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Change cutoff" })));
}
const save = () => act(async () => void fireEvent.click(screen.getByRole("button", { name: "Save and email customers" })));

describe("CutoffChangeDialog", () => {
  it("sends the hour and both dates of a temporary change", async () => {
    await open();
    await type("New cutoff hour (0–23)", "12");
    await type("From", "2026-12-24");
    await type("Until (optional)", "2026-12-26");
    await save();
    expect(createCutoffChangeAction).toHaveBeenCalledWith({ fromDate: "2026-12-24", untilDate: "2026-12-26", hour: 12 });
  });

  it("sends no end date for a permanent change, and drops one that falls before a new start", async () => {
    await open();
    await type("New cutoff hour (0–23)", "0");
    await type("From", "2026-12-20");
    await type("Until (optional)", "2026-12-22");
    await type("From", "2026-12-24");
    await save();
    expect(createCutoffChangeAction).toHaveBeenCalledWith({ fromDate: "2026-12-24", untilDate: undefined, hour: 0 });
  });

  it("will not save without an hour from 0 to 23 and a first date", async () => {
    await open();
    await type("From", "2026-12-24");
    expect(screen.getByRole("button", { name: "Save and email customers" })).toBeDisabled();
    await type("New cutoff hour (0–23)", "24");
    expect(screen.getByRole("button", { name: "Save and email customers" })).toBeDisabled();
  });
});
