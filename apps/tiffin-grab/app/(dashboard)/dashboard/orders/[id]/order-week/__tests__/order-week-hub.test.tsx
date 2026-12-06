// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Trip } from "@/lib/deliveries/view";
import type { OrderWeek } from "@/lib/deliveries/view/order-week.service";
import { OrderWeekHub } from "@/app/(dashboard)/dashboard/orders/[id]/order-week/order-week-hub";
import { BOX_LABEL, boxStatus } from "@/app/(dashboard)/dashboard/orders/[id]/order-week/order-month-calendar";

const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), replace }),
  useSearchParams: () => new URLSearchParams("tab=deliveries"),
}));
vi.mock("@foundry/ui/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const rel = vi.hoisted(() => vi.fn());
const pse = vi.hoisted(() => vi.fn());
vi.mock("@/lib/deliveries/customer-actions", () => ({
  applyMyDeliverySwap: vi.fn(), pauseMyDays: pse, loadMyPauseDays: vi.fn(async () => ({ ok: true, days: [] })), releaseMyDays: rel, removeMyDeliverySwap: vi.fn(), rescheduleMyDelivery: vi.fn(),
  scheduleMyPooledTiffin: vi.fn(), unskipMyDelivery: vi.fn(),
  setMyDeliveryAddress: vi.fn(), saveDeliveryMeals: vi.fn(),
}));
const sds = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => ({ ok: true, message: "Delivery status updated" })));
vi.mock("@/app/(dashboard)/dashboard/orders/[id]/actions", () => ({ setDeliveryStatusAction: sds }));
// The ReUI calendar is exercised in the browser; here a stub with one button per agenda day drives the hub.
vi.mock("@/app/(dashboard)/dashboard/orders/[id]/order-week/order-month-calendar", async (orig) => {
  const real = await orig<typeof import("@/app/(dashboard)/dashboard/orders/[id]/order-week/order-month-calendar")>();
  return {
    ...real,
    OrderMonthCalendar: ({ agenda, now, selectedDay, onPickDay }: { agenda: Record<string, Parameters<typeof real.boxStatus>[0][]>; now: number; selectedDay: string | null; onPickDay: (iso: string) => void }) => (
      <div data-testid="month-calendar">
        {Object.entries(agenda).map(([d, ds]) => (
          <button key={d} type="button" aria-pressed={d === selectedDay} onClick={() => onPickDay(d)}>{`${d}, ${real.BOX_LABEL[real.boxStatus(ds[0]!, now)]}`}</button>
        ))}
      </div>
    ),
  };
});
const pick = (iso: string) => fireEvent.click(within(screen.getByTestId("month-calendar")).getByRole("button", { name: new RegExp(`^${iso},`) }));
afterEach(cleanup);

const NOW = Date.parse("2026-09-21T12:00:00Z");
const day = (date: string, dish: string, locksWith: string | null = null) => ({ date, dishSummary: dish, swaps: [], locksWith });
const mon: Trip = {
  orderId: "o", date: "2026-09-21", deliveryId: "d1", units: 2, coversDates: ["2026-09-21", "2026-09-22"], coversLabel: "Covers Mon + Tue",
  eatingDays: [day("2026-09-21", "Dal"), day("2026-09-22", "Kadhi", "2026-09-21")], status: "upcoming", cutoffAt: NOW + 30 * 3600e3,
  mergedInto: null, isMakeup: false, rescheduled: false,
};
const data = {
  plan: {
    orderId: "o", today: "2026-09-21", days: [], categoryLabels: {}, categoryPortions: {}, categoryPortionSlots: {}, swapCategories: {},
    sub: { publicId: "o", mealSizeName: "Large", planName: "Veg", status: "active", displayStatus: "active" },
    counts: { total: 20, delivered: 4, remaining: 16, holdDays: 0, persons: 1, lastDeliveryDate: "2026-10-02", deliveryWeekdays: ["mon"] },
    ctx: { cutoffHour: 18, timezone: "UTC", lastDeliveryDate: "2026-10-02", deliveryWeekdays: ["mon"], active: true },
    pause: { limits: {}, usage: {} },
  },
  trips: [mon],
  agenda: {
    "2026-09-21": [{ orderId: "o", status: "scheduled", cutoffAt: mon.cutoffAt, deliveryDate: "2026-09-21", truck: true, units: 2, covers: mon.coversDates }],
    "2026-09-22": [{ orderId: "o", status: "scheduled", cutoffAt: mon.cutoffAt, deliveryDate: "2026-09-21", truck: false, units: 2, covers: mon.coversDates }],
    "2026-10-05": [{ orderId: "o", status: "scheduled", cutoffAt: mon.cutoffAt, deliveryDate: "2026-10-05", truck: true, units: 1, covers: ["2026-10-05"] }],
  },
  weekStart: "2026-09-21", firstWeek: "2026-09-21", lastWeek: "2026-10-05", now: NOW,
} as unknown as OrderWeek;

describe("OrderWeekHub (admin, shadcn)", () => {
  it("menu not released: notice shows, but days stay listed and movable (customer parity)", () => {
    const out = { ...data, plan: { ...data.plan, days: [{ date: "2026-09-21", menuWeekId: null, meal: null }] } } as unknown as OrderWeek;
    render(<OrderWeekHub data={out} />);
    expect(screen.getByTestId("menu-not-released")).toHaveTextContent("Menu not released yet.");
    expect(screen.getByRole("button", { name: "Move to another day" })).toBeTruthy();
    expect(screen.getByTestId("month-calendar")).toBeInTheDocument();
  });
  it("a free tiffin says so, with staff's note, in the day panel", () => {
    render(<OrderWeekHub data={{ ...data, trips: [{ ...mon, complimentaryNote: "Missed Oct 5" }] } as OrderWeek} />);
    expect(screen.getByTestId("complimentary-note")).toHaveTextContent("Free tiffinMissed Oct 5");
  });
  it("a Mon trip feeds Mon and Tue; picking Tue on the calendar names the delivery that carries it", () => {
    render(<OrderWeekHub data={data} />);
    pick("2026-09-22");
    const block = screen.getByTestId("delivery-block");
    expect(block).toHaveTextContent("Tue, Sep 22");
    expect(block).toHaveTextContent("Comes with the Mon, Sep 21 delivery");
    expect(block).toHaveTextContent("2 tiffins");
  });
  it("the calendar is the only navigator: a day in this week selects it, one in another week navigates there and keeps the tab", () => {
    replace.mockClear();
    render(<OrderWeekHub data={data} />);
    expect(screen.queryByTestId("week-timeline")).toBeNull();
    pick("2026-09-22");
    expect(screen.getByTestId("delivery-block")).toHaveTextContent("Tue, Sep 22");
    expect(within(screen.getByTestId("month-calendar")).getByRole("button", { name: /^2026-09-22,/ })).toHaveAttribute("aria-pressed", "true");
    expect(replace).not.toHaveBeenCalled();
    pick("2026-10-05");
    expect(replace.mock.calls[0]![0]).toContain("week=2026-10-05");
    expect(replace.mock.calls[0]![0]).toContain("trip=2026-10-05");
    expect(replace.mock.calls[0]![0]).toContain("tab=deliveries");
  });
  it("calendar chips use the status dropdown's states: awaiting past the cutoff, OptimoRoute's not delivered apart from a hold, Paused, Holiday", () => {
    const dot = (over: object) => ({ orderId: "o", status: "scheduled", cutoffAt: NOW - 1, deliveryDate: "2026-09-21", truck: true, units: 1, covers: [], ...over }) as Parameters<typeof boxStatus>[0];
    const label = (over: object) => BOX_LABEL[boxStatus(dot(over), NOW)];
    expect(label({})).toBe("Awaiting confirmation");
    expect(label({ cutoffAt: NOW + 1 })).toBe("Upcoming");
    expect(label({ status: "skipped", optimoCompletionStatus: "failed" })).toBe("Not delivered");
    expect(label({ status: "skipped" })).toBe("On hold");
    expect(label({ status: "paused" })).toBe("Paused");
    expect(label({ status: "paused", holiday: "Diwali" })).toBe("Holiday");
  });
  it("the day's stepper shows its stage and what each stop is waiting on, with the driver once routed", () => {
    render(<OrderWeekHub data={data} routing={[{ publicId: "d1", deliveryDate: "2026-09-21", status: "scheduled", routeDriverName: "Ravi", routeSyncedAt: 1 }]} />);
    const journey = screen.getByTestId("journey");
    expect(journey).toHaveAttribute("aria-label", "Scheduled delivery");
    expect(journey).toHaveTextContent("Changes until");
    expect(journey).toHaveTextContent("Driver Ravi");
    expect(journey).toHaveTextContent("Due Mon, Sep 21");
  });
  it("More shows the delivery ID and the OptimoRoute push for that day", () => {
    render(<OrderWeekHub data={data} routing={[{ publicId: "d1", deliveryDate: "2026-09-21", status: "scheduled", routeDriverName: null, routeSyncedAt: null }]} />);
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    expect(screen.getByTestId("delivery-id")).toHaveTextContent("d1");
    expect(within(screen.getByTestId("route-controls")).getByRole("button", { name: "Push" })).toBeEnabled();
    expect(within(screen.getByTestId("route-controls")).getByRole("button", { name: "Remove" })).toBeDisabled();
  });
  it("offers the customer's three actions (Edit meal, Move, Change address), no Swap or Hold; Move opens an eating-day picker", () => {
    render(<OrderWeekHub data={data} />);
    expect(screen.queryByRole("button", { name: /^Hold/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Swap/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Edit meal" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Change address" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Move to another day" }));
    expect(screen.getByRole("dialog", { name: /Move Mon, Sep 21/ })).toBeInTheDocument();
  });
  it("a finished plan still lists its days but offers no action", () => {
    render(<OrderWeekHub data={data} canEditDeliveryStatus readOnly />);
    expect(screen.getByText(/tiffins left/)).toBeInTheDocument();
    for (const name of ["Edit meal", "Change address", "Move to another day", "Pause or resume days"]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
    expect(screen.queryAllByRole("combobox")).toEqual([]);
    // The status box still says where the day stands, with no buttons in it.
    expect(within(screen.getByTestId("status-card")).queryAllByRole("button")).toEqual([]);
  });
  it("reschedule shows all eating days in a week picker (week label + arrows); the delivery day is chosen automatically", () => {
    const d2 = { ...data, plan: { ...data.plan, ctx: { ...data.plan.ctx, deliveryWeekdays: ["mon", "tue", "wed", "thu", "fri"] } } } as unknown as OrderWeek;
    // The shared Move sheet reads the wall clock (same as the customer's); pin it to the fixture.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(data.now);
    render(<OrderWeekHub data={d2} />);
    fireEvent.click(screen.getByRole("button", { name: "Move to another day" }));
    const picker = within(within(screen.getByRole("dialog")).getByTestId("week-timeline"));
    expect(picker.getByRole("button", { name: "Next week" })).toBeInTheDocument();
    const sat = picker.getByRole("button", { name: /Saturday, September 26/ });
    expect(sat).not.toHaveAttribute("aria-disabled");
    fireEvent.click(sat);
    expect(screen.getByText("Arrives Fri, Sep 25")).toBeInTheDocument();
    vi.useRealTimers();
  });
  it("info button explains the trip", () => {
    render(<OrderWeekHub data={data} />);
    pick("2026-09-22");
    fireEvent.click(screen.getByRole("button", { name: "Details for Tue, Sep 22" }));
    expect(screen.getByRole("dialog", { name: /Tue, Sep 22 · meal/ })).toBeInTheDocument();
  });
  describe("status card", () => {
    // Same day as NOW, cutoff passed: the driver should have confirmed it by now.
    const due = { ...mon, cutoffAt: NOW - 1 };
    const dueData = { ...data, trips: [due], agenda: { ...data.agenda, "2026-09-21": [{ ...data.agenda["2026-09-21"]![0]!, cutoffAt: NOW - 1 }] } } as unknown as OrderWeek;
    it("before the cutoff it says there is nothing to confirm and offers no status buttons", () => {
      render(<OrderWeekHub data={data} canEditDeliveryStatus />);
      const card = within(screen.getByTestId("status-card"));
      expect(card.getByText("Upcoming")).toBeInTheDocument();
      expect(card.getByText("Nothing to confirm yet.")).toBeInTheDocument();
      for (const name of ["Mark delivered", "Mark not delivered…", "Put on hold…"]) expect(card.queryByRole("button", { name })).toBeNull();
      // The day's own actions live in the same box.
      expect(card.getByRole("button", { name: "Move to another day" })).toBeInTheDocument();
    });
    it("on the day, past the cutoff: Mark delivered saves delivered", async () => {
      sds.mockClear();
      render(<OrderWeekHub data={dueData} canEditDeliveryStatus />);
      const card = within(screen.getByTestId("status-card"));
      expect(card.getByText("Awaiting confirmation")).toBeInTheDocument();
      fireEvent.click(card.getByRole("button", { name: "Mark delivered" }));
      await vi.waitFor(() => expect(sds).toHaveBeenCalledWith("d1", "delivered"));
    });
    it("Mark not delivered asks first, then saves not_delivered", async () => {
      sds.mockClear();
      render(<OrderWeekHub data={dueData} canEditDeliveryStatus />);
      fireEvent.click(within(screen.getByTestId("status-card")).getByRole("button", { name: "Mark not delivered…" }));
      expect(sds).not.toHaveBeenCalled();
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Mark not delivered" }));
      await vi.waitFor(() => expect(sds).toHaveBeenCalledWith("d1", "not_delivered"));
    });
    it("a delivered day offers Undo, which sets it back", async () => {
      sds.mockClear();
      render(<OrderWeekHub data={{ ...data, trips: [{ ...mon, status: "delivered" }] } as unknown as OrderWeek} canEditDeliveryStatus />);
      const card = within(screen.getByTestId("status-card"));
      expect(card.getByText("Delivered")).toBeInTheDocument();
      fireEvent.click(card.getByRole("button", { name: "Undo" }));
      await vi.waitFor(() => expect(sds).toHaveBeenCalledWith("d1", "upcoming"));
    });
    it("the banner counts deliveries waiting for confirmation, for staff who can settle them", () => {
      render(<OrderWeekHub data={dueData} canEditDeliveryStatus />);
      expect(screen.getByTestId("needs-action")).toHaveTextContent("1 delivery is waiting for confirmation.");
      cleanup();
      render(<OrderWeekHub data={dueData} />);
      expect(screen.queryByTestId("needs-action")).toBeNull();
    });
  });

  it("pause is the same control; on hold appears only for an admin", () => {
    const held = {
      ...mon,
      status: "failed" as const,
      units: 1,
      coversDates: ["2026-09-21"],
      coversLabel: null,
      eatingDays: [day("2026-09-21", "Dal")],
    };
    const heldData = { ...data, trips: [held] } as unknown as OrderWeek;
    render(<OrderWeekHub data={heldData} />);
    expect(screen.getByRole("button", { name: "Pause or resume days" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Release hold|On hold/ })).toBeNull();
    expect(screen.getAllByRole("button", { name: /Move to another day/ }).length).toBeGreaterThan(0);
    cleanup();
    render(<OrderWeekHub data={heldData} canEditDeliveryStatus />);
    expect(screen.getByRole("button", { name: "Release hold to a new day" })).toBeTruthy();
    expect(within(screen.getByTestId("status-card")).getByText("On hold")).toBeInTheDocument();
  });
  describe("pause", () => {
    const paused = { ...mon, status: "paused" as const, deliveryId: "d1" };
    const pdot = (date: string) => [date, [{ orderId: "o", status: "paused", cutoffAt: NOW + 30 * 3600e3, deliveryDate: date, truck: true, units: 1, covers: [date], deliveryId: `x-${date}` }]] as const;
    const withPaused = (n: number, over: object = {}) => ({
      ...data,
      trips: [paused],
      agenda: { ...data.agenda, ...Object.fromEntries([pdot("2026-09-21"), ...(n > 1 ? [pdot("2026-09-23")] : [])]) },
      plan: { ...data.plan, ...over },
    }) as unknown as OrderWeek;
    it("a paused day offers Resume this day beside Move, the same as the customer's card", () => {
      render(<OrderWeekHub data={withPaused(1)} />);
      expect(screen.getByRole("button", { name: "Resume this day" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Move to another day" })).toBeInTheDocument();
      // Resume all lives in the pause drawer now, not on the page.
      expect(screen.queryByRole("button", { name: "Resume all" })).toBeNull();
    });
    it("an upcoming day offers Pause this day, which pauses only that date", async () => {
      pse.mockReset();
      pse.mockResolvedValue({ ok: true, paused: ["2026-09-21"], skipped: [] });
      render(<OrderWeekHub data={data} />);
      fireEvent.click(screen.getByRole("button", { name: "Pause this day" }));
      await vi.waitFor(() => expect(pse).toHaveBeenCalledWith("o", ["2026-09-21"]));
    });
    it("Resume this day releases the selected date", async () => {
      rel.mockReset();
      rel.mockResolvedValue({ ok: true, dates: ["2026-09-21"] });
      render(<OrderWeekHub data={withPaused(1)} />);
      fireEvent.click(screen.getByRole("button", { name: "Resume this day" }));
      await vi.waitFor(() => expect(rel).toHaveBeenCalledWith("o", ["2026-09-21"]));
    });
    it("a day past cutoff has no Resume (the hold is the after-cutoff tool)", () => {
      const lapsed = { ...mon, status: "failed" as const, lapsedPause: true };
      render(<OrderWeekHub data={{ ...data, trips: [lapsed] } as unknown as OrderWeek} />);
      expect(screen.queryByRole("button", { name: "Resume this day" })).toBeNull();
    });
    it("a trial plan has no Pause", () => {
      render(<OrderWeekHub data={{ ...data, plan: { ...data.plan, sub: { ...data.plan.sub, trial: true } } } as unknown as OrderWeek} />);
      expect(screen.queryByRole("button", { name: /^Pause/ })).toBeNull();
    });
    it("a fully paused plan reads that way next to its (still active) status", () => {
      render(<OrderWeekHub data={withPaused(1, { sub: { ...data.plan.sub, fullyPaused: true } })} />);
      expect(screen.getByText("All upcoming days paused")).toBeInTheDocument();
    });
  });
});

describe("OrderWeekHub header on a day plan", () => {
  it("keeps the plural for a one-tiffin plan", () => {
    const one = { ...data, plan: { ...data.plan, counts: { ...data.plan.counts, total: 1, remaining: 0, delivered: 1 } } } as unknown as OrderWeek;
    render(<OrderWeekHub data={one} />);
    expect(document.body).toHaveTextContent("0 of 1 tiffins left");
  });
});

describe("OrderWeekHub on a holiday", () => {
  it("the selected closed day shows the holiday note for staff, and a held one says to place it", () => {
    const heldDot = { orderId: "o", status: "skipped", cutoffAt: NOW - 1000, deliveryDate: "2026-09-21", truck: true, units: 1, covers: ["2026-09-21"], holiday: "Thanksgiving" };
    const held: Trip = { ...mon, status: "failed", coversDates: ["2026-09-21"], eatingDays: [mon.eatingDays[0]!], holidayName: "Thanksgiving", cutoffAt: NOW - 1000 };
    render(<OrderWeekHub data={{ ...data, trips: [held], agenda: { "2026-09-21": [heldDot] } } as unknown as OrderWeek} />);
    pick("2026-09-21");
    const block = screen.getByTestId("delivery-block");
    expect(within(block).getByTestId("holiday-note")).toHaveTextContent("Holiday: Thanksgiving");
    expect(within(block).getByTestId("holiday-note")).toHaveTextContent("The kitchen was closed that day. Place this tiffin on another day.");
    expect(block).toHaveTextContent("Holiday");
    expect(block).not.toHaveTextContent("Not delivered");
  });

  it("an admin who can edit statuses gets no status dropdown on a held holiday day, and nothing on the card reads On hold, Not delivered or Upcoming", () => {
    const heldDot = { orderId: "o", status: "skipped", cutoffAt: NOW - 1000, deliveryDate: "2026-09-21", truck: true, units: 1, covers: ["2026-09-21"], holiday: "Thanksgiving" };
    const held: Trip = { ...mon, status: "failed", coversDates: ["2026-09-21"], eatingDays: [mon.eatingDays[0]!], holidayName: "Thanksgiving", cutoffAt: NOW - 1000 };
    render(<OrderWeekHub canEditDeliveryStatus data={{ ...data, trips: [held], agenda: { "2026-09-21": [heldDot] } } as unknown as OrderWeek} />);
    pick("2026-09-21");
    const block = screen.getByTestId("delivery-block");
    const card = within(within(block).getByTestId("status-card"));
    expect(card.getByText("Holiday")).toBeInTheDocument();
    for (const name of ["Mark delivered", "Mark not delivered…", "Put on hold…", "Undo"]) expect(card.queryByRole("button", { name })).toBeNull();
    expect(block).toHaveTextContent("Holiday");
    expect(block).not.toHaveTextContent(/On hold|Not delivered|Upcoming/);
    expect(within(block).getByTestId("holiday-note")).toHaveTextContent("Place this tiffin on another day.");
  });
});

describe("OrderWeekHub on a meal plan", () => {
  beforeEach(() => vi.spyOn(Date, "now").mockReturnValue(NOW));
  afterEach(() => vi.restoreAllMocks());

  const date = "2026-09-27";
  const dishes = [
    { dishPublicId: "p0", name: "Fx Meal 0", chosen: 2, auto: 1 },
    { dishPublicId: "p1", name: "Fx Meal 1", chosen: 4, auto: 0 },
  ];
  const meal = (o: Partial<Trip> = {}) =>
    ({ ...mon, date, deliveryId: "d9", units: 7, coversDates: [date], coversLabel: null, eatingDays: [{ date, dishSummary: null, swaps: [], locksWith: null }], meals: { state: "calculated", units: 7, dishes }, ...o }) as Trip;
  const closed = () => meal({ status: "cutoff-passed", cutoffAt: NOW - 1 });
  const mealData = (t: Trip) =>
    ({
      ...data,
      plan: {
        ...data.plan,
        counts: { ...data.plan.counts, total: 14, remaining: 12, scheduled: 12 },
        ctx: { ...data.plan.ctx, deliveryWeekdays: ["sun"], quantity: { weeklyUnits: 7, maxWeeks: 2 } },
      },
      trips: [t],
      agenda: { [date]: [{ orderId: "o", status: "scheduled", cutoffAt: t.cutoffAt, deliveryDate: date, truck: true, units: 7, covers: [date] }] },
      weekStart: date,
    }) as unknown as OrderWeek;

  it("a meal delivery lists dish counts with auto marks and counts meals", () => {
    render(<OrderWeekHub data={mealData(meal())} />);
    const block = screen.getByTestId("delivery-block");
    expect(block).toHaveTextContent("Fx Meal 0 ×3");
    expect(block).toHaveTextContent("1 auto");
    expect(block).toHaveTextContent("7 meals");
    expect(document.body).toHaveTextContent("12 of 14 meals left");
    expect(screen.queryByRole("button", { name: /Swap/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit meals" })).toBeNull();
  });
  it("Choose meals opens the meal sheet, not the pick grid", () => {
    render(<OrderWeekHub data={mealData(meal())} />);
    fireEvent.click(screen.getByRole("button", { name: "Choose meals" }));
    expect(screen.getByRole("button", { name: "Increase Fx Meal 0" })).toBeInTheDocument();
  });
  it("past the cutoff, only staff who can edit meals get Edit meals", () => {
    render(<OrderWeekHub data={mealData(closed())} />);
    expect(screen.queryByRole("button", { name: "Edit meals" })).toBeNull();
    cleanup();
    render(<OrderWeekHub data={mealData(closed())} canEditMeals readOnly />);
    expect(screen.queryByRole("button", { name: "Edit meals" })).toBeNull();
    cleanup();
    render(<OrderWeekHub data={mealData(closed())} canEditMeals />);
    fireEvent.click(screen.getByRole("button", { name: "Edit meals" }));
    fireEvent.click(screen.getByRole("button", { name: "Decrease Fx Meal 0" }));
    expect(screen.getByText("Account for all 7 meals")).toBeInTheDocument();
  });
  it("the info dialog of a meal delivery counts meals", () => {
    render(<OrderWeekHub data={mealData(meal())} />);
    fireEvent.click(screen.getByRole("button", { name: "Details for Sun, Sep 27" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("7 meals");
    expect(dialog).toHaveTextContent("Fx Meal 0 ×3");
    expect(dialog).not.toHaveTextContent("covering");
  });
  it("a held meal delivery is called a delivery", () => {
    render(<OrderWeekHub data={mealData(meal({ status: "failed", cutoffAt: NOW - 1 }))} canEditDeliveryStatus />);
    expect(screen.getByTestId("status-card")).toHaveTextContent("Held by staff. This delivery won't go out on this day.");
  });
});
