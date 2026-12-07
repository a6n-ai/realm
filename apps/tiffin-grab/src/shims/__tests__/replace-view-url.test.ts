// @vitest-environment jsdom
import { createBrowserHistory } from "@tanstack/react-router";
import { expect, it, vi } from "vitest";
import { replaceViewUrl } from "../replace-view-url";

it("rewrites the address without telling the router, and keeps the router's own entry state", () => {
  const history = createBrowserHistory();
  history.replace("/me?week=2030-01-07", { kept: true });
  history.flush();
  const moved = vi.fn();
  history.subscribe(moved);
  replaceViewUrl("?week=2030-01-07&trip=2030-01-09");
  history.flush();
  expect(window.location.search).toBe("?week=2030-01-07&trip=2030-01-09");
  expect(window.history.state.kept).toBe(true);
  expect(moved).not.toHaveBeenCalled();
  history.destroy();
});
