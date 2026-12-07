// @vitest-environment jsdom
import { waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cancelWash, endWash, startWash, WASH_CAP_MS } from "../mode-wash";

const node = () => document.querySelector<HTMLElement>('[data-mode-wash="healthy"]');
const start = () => startWash("healthy", document.createElement("button"));

describe("mode wash", () => {
  afterEach(() => {
    cancelWash();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    delete (Element.prototype as Partial<Element>).animate;
    document.body.innerHTML = "";
  });

  it("adds a wash of the target mode that never takes a tap or a screen reader", () => {
    start();
    expect(node()).not.toBeNull();
    expect(node()!.getAttribute("aria-hidden")).toBe("true");
    expect(node()!.style.pointerEvents).toBe("none");
  });

  it("keeps one wash at a time", () => {
    start();
    start();
    expect(document.querySelectorAll("[data-mode-wash]")).toHaveLength(1);
  });

  it("fades only for its own mode", () => {
    start();
    endWash("tiffin");
    expect(node()).not.toBeNull();
    endWash("healthy");
    expect(node()).toBeNull();
  });

  it("waits for the /me shell's mode", async () => {
    document.body.innerHTML = '<div class="customer-app" data-mode="tiffin"></div>';
    start();
    endWash("healthy");
    expect(node()).not.toBeNull();
    document.querySelector<HTMLElement>(".customer-app")!.dataset.mode = "healthy";
    await waitFor(() => expect(node()).toBeNull());
  });

  it("never stays past the cap", () => {
    vi.useFakeTimers();
    start();
    vi.advanceTimersByTime(WASH_CAP_MS);
    expect(node()).toBeNull();
  });

  it("finishes growing before it fades, and goes without waiting for the animation to report", () => {
    vi.useFakeTimers();
    const animate = vi.fn();
    Element.prototype.animate = animate;
    start();
    expect(animate.mock.calls[0]![0]).toEqual({ transform: ["scale(0)", "scale(1)"] });
    endWash("healthy");
    expect(animate).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(360);
    expect(animate.mock.calls[1]![0]).toEqual({ opacity: [1, 0] });
    vi.advanceTimersByTime(220);
    expect(node()).toBeNull();
  });

  it("no wash with reduced motion", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    start();
    expect(node()).toBeNull();
  });
});
