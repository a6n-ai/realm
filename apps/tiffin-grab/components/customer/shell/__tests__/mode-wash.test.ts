// @vitest-environment jsdom
import { waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cancelWash, endWash, startWash, WASH_CAP_MS, WASH_HOLD_MS } from "../mode-wash";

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

  it("says which mode was switched on", () => {
    start();
    expect(node()!.textContent).toBe("Healthy mode activated");
    startWash("tiffin", document.createElement("button"));
    expect(document.querySelector('[data-mode-wash="tiffin"]')!.textContent).toBe("Indian mode activated");
  });

  it("holds long enough to read before it fades, and goes without waiting for the animation to report", () => {
    vi.useFakeTimers();
    const animate = vi.fn();
    Element.prototype.animate = animate;
    const faded = () => animate.mock.calls.some(([frames]) => JSON.stringify(frames) === '{"opacity":[1,0]}');
    start();
    expect(animate.mock.calls[0]![0]).toEqual({ transform: ["scale(0)", "scale(1)"] });
    endWash("healthy");
    vi.advanceTimersByTime(WASH_HOLD_MS - 1);
    expect(faded()).toBe(false);
    vi.advanceTimersByTime(1);
    expect(faded()).toBe(true);
    vi.advanceTimersByTime(220);
    expect(node()).toBeNull();
  });

  it("animates transform and opacity only", () => {
    const animate = vi.fn();
    Element.prototype.animate = animate;
    start();
    expect(animate.mock.calls.length).toBeGreaterThan(3);
    for (const [frames] of animate.mock.calls) {
      for (const key of Object.keys(frames)) expect(["transform", "opacity"]).toContain(key);
    }
  });

  it("no wash with reduced motion", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    start();
    expect(node()).toBeNull();
  });
});
