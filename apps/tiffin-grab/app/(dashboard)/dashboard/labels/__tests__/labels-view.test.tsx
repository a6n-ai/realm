// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, screen } from "@testing-library/react";
import { render } from "@/lib/web/test-render";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LabelList } from "../labels-view";

vi.mock("@/lib/web/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/dashboard/labels",
  useSearchParams: () => new URLSearchParams(),
}));

afterEach(cleanup);

describe("label list", () => {
  it("names the meal deliveries that have no menu, even with no labels", () => {
    render(<LabelList labels={[]} missingMenu={[{ deliveryPublicId: "d1", customerName: "Asha" }, { deliveryPublicId: "d2", customerName: "Bo" }]} />);
    expect(screen.getByRole("alert")).toHaveTextContent("No labels for 2 meal deliveries without a menu: Asha, Bo");
  });

  it("says nothing when every delivery has a menu", () => {
    render(<LabelList labels={[]} />);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
