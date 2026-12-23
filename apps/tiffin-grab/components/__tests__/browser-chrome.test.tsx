// @vitest-environment jsdom
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BrowserChrome } from "../browser-chrome";

vi.mock("@/lib/web/navigation", () => ({ usePathname: () => "/subscribe" }));
vi.mock("@foundry/themes", () => ({ useTheme: () => ({ resolvedTheme: "dark" }) }));

describe("BrowserChrome", () => {
  afterEach(() => { cleanup(); vi.restoreAllMocks(); document.body.replaceChildren();document.body.removeAttribute("style"); });

  it("repaints the page ground when the mode changes on the same path", async () => {
    const real = window.getComputedStyle.bind(window);
    vi.spyOn(window, "getComputedStyle").mockImplementation((el) => {
      if (el !== document.body) return real(el);
      const mode = document.querySelector("[data-mode]")?.getAttribute("data-mode");
      return { backgroundColor: mode === "healthy" ? "rgb(63, 20, 40)" : "rgb(31, 46, 38)" } as CSSStyleDeclaration;
    });
    const shell = document.body.appendChild(document.createElement("div"));
    shell.dataset.mode = "healthy";
    render(<BrowserChrome />);
    expect(document.body.style.backgroundColor).toBe("rgb(63, 20, 40)");
    shell.dataset.mode = "tiffin";
    await waitFor(() => expect(document.body.style.backgroundColor).toBe("rgb(31, 46, 38)"));
    expect(document.documentElement.style.backgroundColor).toBe("rgb(31, 46, 38)");
    // A router that swaps the wrapper node instead of editing it.
    const next = document.createElement("div");
    next.dataset.mode = "healthy";
    shell.replaceWith(next);
    await waitFor(() => expect(document.body.style.backgroundColor).toBe("rgb(63, 20, 40)"));
  });

  it("repaints when the Health form mounts after the mode has flipped", async () => {
    const real = window.getComputedStyle.bind(window);
    vi.spyOn(window, "getComputedStyle").mockImplementation((el) => el !== document.body ? real(el) : ({ backgroundColor: document.querySelector(".order-flow") ? "rgb(212, 241, 196)" : "rgb(255, 255, 255)" }) as CSSStyleDeclaration);
    const shell = document.body.appendChild(document.createElement("div"));
    shell.dataset.mode = "healthy";
    render(<BrowserChrome />);
    expect(document.body.style.backgroundColor).toBe("rgb(255, 255, 255)");
    shell.appendChild(document.createElement("div")).className = "order-flow";
    await waitFor(() => expect(document.body.style.backgroundColor).toBe("rgb(212, 241, 196)"));
  });
});
