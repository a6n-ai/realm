// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ComplimentaryControl } from "./complimentary-control";
import { StartDateControl } from "./start-date-control";

vi.mock("@/lib/web/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }));
vi.mock("./actions", () => ({ changeStartDateAction: async () => ({ ok: true }), grantComplimentaryAction: async () => ({ ok: true }) }));

beforeAll(() => {
  Element.prototype.getAnimations = () => [];
  Element.prototype.checkVisibility = () => true;
});

afterEach(cleanup);

const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;

// A native date field's `min` does not stop a typed earlier day, so the button has to.
describe("order date dialogs", () => {
  it("does not save a start date earlier than the earliest allowed", async () => {
    render(<StartDateControl orderId="o1" startDate="2027-01-11" minDate="2027-01-04" allowedDays={["mon"]} />);
    await userEvent.click(button("Edit"));
    fireEvent.change(await screen.findByLabelText("Start date"), { target: { value: "2026-12-28" } });
    expect(button("Save").disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Start date"), { target: { value: "2027-01-18" } });
    expect(button("Save").disabled).toBe(false);
  });

  it("does not give a free tiffin before the earliest allowed day", async () => {
    render(<ComplimentaryControl orderId="o1" ended={false} minDate="2027-01-04" allowedDays={["mon"]} />);
    await userEvent.click(button("Give free tiffin"));
    fireEvent.change(await screen.findByLabelText("Delivery date"), { target: { value: "2026-12-28" } });
    fireEvent.change(screen.getByLabelText("Reason (the customer sees this)"), { target: { value: "Missed" } });
    expect(button("Add free tiffin").disabled).toBe(true);
  });
});
