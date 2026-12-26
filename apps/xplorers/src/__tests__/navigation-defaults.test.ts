import { navigationDefaults } from "@foundry/navigation/router";
import { expect, test, vi } from "vitest";
import { getRouter } from "../router";

vi.mock("../routeTree.gen", async () => ({ routeTree: (await import("@tanstack/react-router")).createRootRoute() }));

test("the app uses the shared navigation timing, preloading and caching", () => {
  expect(getRouter().options).toMatchObject(navigationDefaults);
});
