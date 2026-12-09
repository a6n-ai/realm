// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("@/lib/web/navigation", () => ({ useRouter: () => ({ refresh }) }));

import { ModeSync } from "../mode-sync";

function shell(mode: string) {
  const el = document.createElement("div");
  el.className = "customer-app";
  el.dataset.mode = mode;
  document.body.append(el);
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  refresh.mockClear();
});

describe("ModeSync", () => {
  it("refreshes once when the shell shows another mode", () => {
    shell("tiffin");
    const { rerender } = render(<ModeSync mode="healthy" />);
    rerender(<ModeSync mode="healthy" />);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("does nothing when the shell already matches", () => {
    shell("healthy");
    const { rerender } = render(<ModeSync mode="healthy" />);
    rerender(<ModeSync mode="healthy" />);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("renders nothing", () => {
    shell("tiffin");
    const { container } = render(<ModeSync mode="tiffin" />);
    expect(container).toBeEmptyDOMElement();
  });
});
