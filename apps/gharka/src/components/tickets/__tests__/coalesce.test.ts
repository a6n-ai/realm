import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createCoalescer } from "../coalesce";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

test("pings within the window run once, with the last handler", () => {
  const c = createCoalescer(300);
  const a = vi.fn(), b = vi.fn();
  c.schedule(a);
  vi.advanceTimersByTime(100);
  c.schedule(b);
  vi.advanceTimersByTime(199);
  expect(a).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(a).not.toHaveBeenCalled();
  expect(b).toHaveBeenCalledTimes(1);
});

test("a ping after the window runs again", () => {
  const c = createCoalescer(300);
  const run = vi.fn();
  c.schedule(run);
  vi.advanceTimersByTime(300);
  c.schedule(run);
  vi.advanceTimersByTime(300);
  expect(run).toHaveBeenCalledTimes(2);
});

test("cancel drops the pending run", () => {
  const c = createCoalescer(300);
  const run = vi.fn();
  c.schedule(run);
  c.cancel();
  vi.advanceTimersByTime(1000);
  expect(run).not.toHaveBeenCalled();
});
