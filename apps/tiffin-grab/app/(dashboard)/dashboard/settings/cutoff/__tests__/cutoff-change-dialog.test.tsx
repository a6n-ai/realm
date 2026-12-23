// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CutoffChangeDialog } from "../cutoff-change-dialog";

const createCutoffChangeAction = vi.hoisted(() => vi.fn(async () => ({ ok: true, message: "saved" })));
vi.mock("../actions", () => ({ createCutoffChangeAction }));
vi.mock("@/lib/web/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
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
    expect(createCutoffChangeAction).toHaveBeenCalledWith({ fromDate: "2026-12-24", untilDate: "2026-12-26", hour: 12, notify: true });
  });

  it("sends no end date for a permanent change, and drops one that falls before a new start", async () => {
    await open();
    await type("New cutoff hour (0–23)", "0");
    await type("From", "2026-12-20");
    await type("Until (optional)", "2026-12-22");
    await type("From", "2026-12-24");
    await save();
    expect(createCutoffChangeAction).toHaveBeenCalledWith({ fromDate: "2026-12-24", untilDate: undefined, hour: 0, notify: true });
  });

  it("shows which mail the picked dates send", async () => {
    await open();
    await type("New cutoff hour (0–23)", "12");
    await type("From", "2026-12-24");
    expect(screen.getByText("Permanent change")).toBeInTheDocument();
    expect(screen.getByText("From Thu, Dec 24, changes close at 12:00 pm the day before each delivery.")).toBeInTheDocument();
    await type("Until (optional)", "2026-12-26");
    expect(screen.getByText("Temporary change")).toBeInTheDocument();
    expect(screen.getByText("For deliveries from Thu, Dec 24 to Sat, Dec 26, changes close at 12:00 pm the day before.")).toBeInTheDocument();
  });

  it("saves without telling anyone when Notify customers is off", async () => {
    await open();
    await type("New cutoff hour (0–23)", "12");
    await type("From", "2026-12-24");
    await act(async () => void fireEvent.click(screen.getByRole("switch", { name: "Notify customers" })));
    expect(screen.queryByText(/^From Thu, Dec 24/)).not.toBeInTheDocument();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Save without email" })));
    expect(createCutoffChangeAction).toHaveBeenCalledWith({ fromDate: "2026-12-24", untilDate: undefined, hour: 12, notify: false });
  });

  it("will not save without an hour from 0 to 23 and a first date", async () => {
    await open();
    await type("From", "2026-12-24");
    expect(screen.getByRole("button", { name: "Save and email customers" })).toBeDisabled();
    await type("New cutoff hour (0–23)", "24");
    expect(screen.getByRole("button", { name: "Save and email customers" })).toBeDisabled();
  });
});
