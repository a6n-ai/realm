// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SubscribeView } from "../subscribe-view";

vi.mock("../wizard", () => ({ Wizard: () => null }));

describe("SubscribeView with nothing to sell", () => {
  afterEach(cleanup);

  it("says Health opens soon and offers the Health menu and the Indian tiffins", () => {
    render(<SubscribeView data={{ kind: "closed", menuHref: "https://health.example.test/menu" }} />);
    expect(screen.getByRole("heading", { name: "Health plans open soon" })).toBeTruthy();
    expect(screen.getByRole("main").getAttribute("id")).toBe("main");
    expect(screen.getByText("See the Health menu").closest("a")?.getAttribute("href")).toBe("https://health.example.test/menu");
    expect(screen.getByText("Indian tiffins").closest("a")?.getAttribute("href")).toBe("/subscribe?mode=tiffin");
  });
});
