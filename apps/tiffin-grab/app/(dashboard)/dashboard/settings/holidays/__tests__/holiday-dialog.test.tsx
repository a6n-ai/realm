// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HolidayDialog } from "../holiday-dialog";

const createHolidayAction = vi.hoisted(() => vi.fn(async () => ({ ok: true, message: "saved" })));
vi.mock("../actions", () => ({ createHolidayAction }));
vi.mock("@/lib/web/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
// Phones use the native date field, which is the one a test can type into.
vi.mock("@foundry/ui/use-mobile", () => ({ useIsMobile: () => true }));

afterEach(cleanup);

const type = (label: string, value: string) => act(() => void fireEvent.change(screen.getByLabelText(label), { target: { value } }));

async function open() {
  render(<HolidayDialog today="2026-12-08" organizations={[{ id: "org_a", name: "A" }]} />);
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Declare holiday" })));
}
const submit = () => act(async () => void fireEvent.click(screen.getAllByRole("button", { name: "Declare holiday" }).at(-1)!));

describe("HolidayDialog", () => {
  it("sends the first and last day of a range", async () => {
    await open();
    await type("From", "2026-12-24");
    await type("Until (optional)", "2026-12-26");
    await type("Name", "Christmas");
    await submit();
    expect(createHolidayAction).toHaveBeenCalledWith(expect.objectContaining({ date: "2026-12-24", endDate: "2026-12-26" }));
  });

  it("drops an end date that falls before a newly picked start", async () => {
    await open();
    await type("From", "2026-12-20");
    await type("Until (optional)", "2026-12-22");
    await type("From", "2026-12-24");
    expect(screen.getByLabelText("Until (optional)")).toHaveValue("");
  });
});
