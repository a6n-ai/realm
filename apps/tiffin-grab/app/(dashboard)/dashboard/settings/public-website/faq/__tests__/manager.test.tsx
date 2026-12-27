// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { FaqManager } from "../manager";

vi.mock("@/lib/web/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("../actions", () => ({ saveFaqAction: vi.fn(), retireFaqAction: vi.fn() }));
afterEach(cleanup);

const faq = (question: string, canEdit: boolean) => ({ publicId: question, question, answer: "A", sortOrder: 0, active: true, canEdit });

it("offers Edit only on FAQs the viewer may change, and labels the rest Shared", () => {
  render(<FaqManager site="tiffingrab" faqs={[faq("Ours", true), faq("Everyone's", false)]} />);
  expect(screen.getByRole("button", { name: "Edit Ours" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Edit Everyone's" })).toBeNull();
  expect(screen.getAllByText("Shared")).toHaveLength(1);
});

it("opens Edit with the saved text, and Add blank afterwards", () => {
  render(<FaqManager site="tiffingrab" faqs={[faq("Ours", true)]} />);
  const question = () => (screen.getByLabelText("Question") as HTMLInputElement).value;
  fireEvent.click(screen.getByRole("button", { name: "Edit Ours" }));
  expect(question()).toBe("Ours");
  fireEvent.click(screen.getByText("Add FAQ"));
  expect(question()).toBe("");
});
