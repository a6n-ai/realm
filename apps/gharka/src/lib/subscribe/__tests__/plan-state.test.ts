import { expect, test } from "vitest";
import { currentPlan, endsSoon, planAfter } from "../plan-state";

const plan = (id: string, startDate: string, over: boolean, status = "active", lastDate = "2026-12-24") => ({ id, startDate, over, status, lastDate });
const old = plan("old", "2026-12-15", true);

test("a finished plan gives way to the running one, and to a newer one waiting for approval", () => {
  const running = plan("run", "2026-12-10", false);
  const waiting = plan("wait", "2026-12-28", false, "pending");
  expect(currentPlan([old, running])).toBe(running);
  expect(currentPlan([waiting, old])).toBe(waiting);
  expect(currentPlan([plan("no", "2026-12-28", false, "cancelled"), old])).toBe(old);
  expect(currentPlan([])).toBeUndefined();
});

test("a plan already renewed names the first plan after it", () => {
  const a = plan("a", "2026-12-28", false, "pending");
  const b = plan("b", "2027-01-20", false);
  expect(planAfter([b, a, old], old)).toBe(a);
  expect(planAfter([plan("no", "2026-12-28", false, "cancelled"), old], old)).toBeUndefined();
  expect(planAfter([a, old], a)).toBeUndefined();
  expect(planAfter([plan("beside", "2026-12-20", false), old], old)).toBeUndefined();
});

test("a running plan ends soon in its last seven days", () => {
  const running = plan("run", "2026-12-10", false);
  expect(endsSoon(running, "2026-12-16")).toBe(false);
  expect(endsSoon(running, "2026-12-17")).toBe(true);
  expect(endsSoon(old, "2026-12-26")).toBe(false);
  expect(endsSoon(plan("p", "2026-12-20", false, "pending"), "2026-12-20")).toBe(false);
});
