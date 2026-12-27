// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { TimezoneProvider } from "@foundry/design-system/timezone-provider";
import { NavigationProvider, type NavigationAdapter } from "@foundry/ui/navigation";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppCurrencyProvider } from "@/components/app-currency";
import { ResourceEditor } from "../resource-editor";

const adapter: NavigationAdapter = {
  Link: ({ href, prefetch: _p, replace: _r, scroll: _s, ...rest }) => <a href={href} {...rest} />,
  useRouter: () => ({ replace: () => {}, push: () => {}, back: () => {}, refresh: () => {} }),
  usePathname: () => "/x",
  useSearchParams: () => new URLSearchParams(),
};
vi.mock("@/lib/web/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, refresh: () => {} }),
  usePathname: () => "/x",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("../../actions", () => ({ saveItem: vi.fn(), retireItem: vi.fn(), reactivateItem: vi.fn() }));
window.matchMedia ??= ((q: string) => ({ matches: true, media: q, addEventListener: () => {}, removeEventListener: () => {} })) as never;

const row = (key: string, mealStyle: string | null) => ({ publicId: key, key, name: key, template: "tiffin", active: true, mealStyle });
/** The table also renders as mobile cards, so queries stay in the desktop one. */
const table = () => {
  const { container } = render(
    <NavigationProvider adapter={adapter}>
      <TimezoneProvider tz="America/Toronto"><AppCurrencyProvider currency="CAD">
        <ResourceEditor resource="food-categories" rows={[row("indian", null), row("bowl", "bowl")]} dynamicOptions={{}} sort={{ column: "name", dir: "asc" }} spec={[]} total={2} page={1} size={25} />
      </AppCurrencyProvider></TimezoneProvider>
    </NavigationProvider>,
  );
  return within(container.querySelector("table")!);
};
const templateSelect = async () => (await screen.findByRole("combobox", { name: /Template/ })) as HTMLButtonElement;
afterEach(cleanup);

describe("food category template", () => {
  it("names Meal styles as the owner of its own categories only", () => {
    const t = table();
    expect(t.getAllByText("Managed in Meal styles")).toHaveLength(1);
    expect(t.getAllByText("Indian style (Monday weeks)")).toHaveLength(1);
  });

  it.each([[0, "Indian style (Monday weeks)"], [1, "Managed in Meal styles"]])("is locked when editing row %i", async (i, label) => {
    fireEvent.click(table().getAllByRole("button", { name: "Edit food category" })[i]!);
    const select = await templateSelect();
    expect(select.disabled).toBe(true);
    expect(select.textContent).toContain(label);
  });

  it("can still be picked for a new category", async () => {
    table();
    fireEvent.click(screen.getAllByRole("button", { name: /Add food category/ })[0]!);
    expect((await templateSelect()).disabled).toBe(false);
  });
});
