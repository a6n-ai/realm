// @vitest-environment jsdom
// How @foundry/navigation behaves with a real router. Foundry packages import no framework, so it is tested here.
import { NavigationProgress } from "@foundry/navigation/progress";
import { keepPageOnFilter, navigationDefaults } from "@foundry/navigation/router";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider, useRouterState } from "@tanstack/react-router";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test } from "vitest";

let release = () => {};
let hold = false;
const wait = () => (hold ? new Promise<void>((resolve) => (release = resolve)) : Promise.resolve());
const pause = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

async function open() {
  const root = createRootRoute({ component: () => (<><NavigationProgress useRouterState={useRouterState} /><Outlet /></>) });
  const list = createRoute({
    getParentRoute: () => root,
    path: "/",
    validateSearch: (s: Record<string, unknown>) => ({ q: s.q as string | undefined }),
    loaderDeps: ({ search }) => ({ q: search.q }),
    loader: wait,
    component: () => <input aria-label="Search" />,
    pendingComponent: () => <p>loading list</p>,
  });
  const other = createRoute({ getParentRoute: () => root, path: "/other", loader: wait, component: () => <p>other</p>, pendingComponent: () => <p>loading other</p> });
  const router = keepPageOnFilter(createRouter({ ...navigationDefaults, scrollRestoration: false, routeTree: root.addChildren([list, other]), history: createMemoryHistory({ initialEntries: ["/"] }), isServer: false, origin: "http://localhost" }));
  await act(async () => void render(<RouterProvider router={router as never} />));
  return { router, input: await screen.findByLabelText("Search") };
}

beforeEach(() => void (hold = false));
afterEach(cleanup);

test("the bar shows from the click until the page is ready", async () => {
  const { router } = await open();
  expect(screen.queryByRole("progressbar")).toBeNull();
  hold = true;
  await act(async () => void router.navigate({ to: "/other" as never }));
  expect(screen.getByRole("progressbar")).toBeTruthy();
  await pause(400);
  expect(screen.getByText("loading other")).toBeTruthy();
  await act(async () => release());
  await screen.findByText("other");
  await pause(400);
  expect(screen.queryByRole("progressbar")).toBeNull();
});

test("a same-page refresh, such as a poll, stays silent", async () => {
  const { router } = await open();
  hold = true;
  await act(async () => void router.invalidate());
  expect(screen.queryByRole("progressbar")).toBeNull();
  await act(async () => release());
});

test("a filter keeps the page and its focus while it loads", async () => {
  const { router, input } = await open();
  input.focus();
  hold = true;
  await act(async () => void router.navigate({ to: "/", search: { q: "a" } } as never));
  await pause(400);
  expect(screen.queryByText("loading list")).toBeNull();
  expect(document.activeElement).toBe(input);
  await act(async () => release());
  await pause(50);
  expect(document.activeElement).toBe(input);
});
