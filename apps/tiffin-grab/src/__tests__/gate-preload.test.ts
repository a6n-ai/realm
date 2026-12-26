import { describe, expect, it, vi } from "vitest";
import { Route as Dashboard } from "../routes/dashboard/route";
import { Route as Me } from "../routes/me/route";

const gates = vi.hoisted(() => ({ checkStaffGate: vi.fn(), checkCustomerGate: vi.fn() }));
vi.mock("../lib/dashboard-layout.fns", () => ({ checkStaffGate: gates.checkStaffGate, loadDashboardContext: vi.fn() }));
vi.mock("../lib/customer-shell.fns", () => ({ checkCustomerGate: gates.checkCustomerGate, loadCustomerShell: vi.fn() }));
vi.mock("../components/dashboard-layout", () => ({ DashboardLayout: () => null }));
vi.mock("@/components/customer/page-loading", () => ({ PageLoading: () => null }));
vi.mock("@/components/customer/review-nudge-view", () => ({ ReviewNudgeView: () => null }));
vi.mock("@/components/customer/shell/customer-layout-view", () => ({ CustomerLayoutView: () => null }));

describe("layout gates and preload", () => {
  it.each([
    ["dashboard", Dashboard, gates.checkStaffGate],
    ["me", Me, gates.checkCustomerGate],
  ])("%s: a hover skips the gate, a visit runs it", async (_name, route, gate) => {
    const beforeLoad = route.options.beforeLoad as unknown as (a: { preload: boolean; cause: string }) => Promise<void>;
    await beforeLoad({ preload: true, cause: "preload" });
    expect(gate).not.toHaveBeenCalled();
    await beforeLoad({ preload: false, cause: "enter" });
    expect(gate).toHaveBeenCalledTimes(1);
  });
});
