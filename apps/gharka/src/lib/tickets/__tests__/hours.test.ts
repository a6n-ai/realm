import { describe, expect, it } from "vitest";
import { formatTime, parseSupportHours, supportHoursView, type SupportHours } from "../hours";

const TZ = "America/Toronto";
const cfg: SupportHours = {
  days: [null, ...Array(5).fill({ open: "09:00", close: "18:00" }), { open: "10:00", close: "14:00" }],
  replyWithinHours: 2,
};
// 2026-10-14 is a Wednesday; Toronto is UTC-4 in October.
const at = (iso: string) => Date.parse(`${iso}-04:00`);

describe("supportHoursView", () => {
  it("is null until a day is set", () => {
    expect(supportHoursView({ days: Array(7).fill(null), replyWithinHours: 2 }, TZ)).toBeNull();
  });

  it("reads open, before opening, after closing and across the closed day", () => {
    expect(supportHoursView(cfg, TZ, at("2026-10-14T12:00:00"))).toMatchObject({ open: true, status: "Open now until 6 pm" });
    expect(supportHoursView(cfg, TZ, at("2026-10-14T08:30:00"))?.status).toBe("Closed now. Opens today at 9 am");
    expect(supportHoursView(cfg, TZ, at("2026-10-14T18:00:00"))?.status).toBe("Closed now. Opens tomorrow at 9 am");
    // Saturday after close: Sunday is off, so Monday.
    expect(supportHoursView(cfg, TZ, at("2026-10-17T15:00:00"))?.status).toBe("Closed now. Opens Mon at 9 am");
  });

  it("reads Asia/Dubai 10:00 on a Mon 09:00-18:00 window", () => {
    const monToFri: SupportHours = {
      days: [null, ...Array(5).fill({ open: "09:00", close: "18:00" }), null],
      replyWithinHours: 1,
    };
    // 2026-12-14 is a Monday; Dubai is UTC+4.
    const view = supportHoursView(monToFri, "Asia/Dubai", Date.parse("2026-12-14T10:00:00+04:00"));
    expect(view).toMatchObject({
      open: true,
      status: "Open now until 6 pm",
      reply: "We usually reply within 1 hour during support hours",
    });
  });

  it("reads Sat closed and Sun closed on a Saturday as Opens Mon at 9 am", () => {
    const monToFri: SupportHours = {
      days: [null, ...Array(5).fill({ open: "09:00", close: "18:00" }), null],
      replyWithinHours: null,
    };
    // 2026-12-19 is a Saturday in Dubai.
    const view = supportHoursView(monToFri, "Asia/Dubai", Date.parse("2026-12-19T12:00:00+04:00"));
    expect(view).toMatchObject({
      open: false,
      detail: "Opens Mon at 9 am",
      status: "Closed now. Opens Mon at 9 am",
      reply: null,
    });
  });

  it("lists the week Monday first and words the reply time", () => {
    const v = supportHoursView(cfg, TZ, at("2026-10-14T12:00:00"))!;
    expect(v.week.map((r) => r.day)).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
    expect(v.week[5].hours).toBe("10 am – 2 pm");
    expect(v.week[6].hours).toBe("Closed");
    expect(v.week.find((r) => r.today)?.day).toBe("Wed");
    expect(v.reply).toBe("We usually reply within 2 hours during support hours");
    expect(v.detail).toBe("Until 6 pm today");
    expect(v.groups).toEqual([
      { days: "Mon – Fri", hours: "9 am – 6 pm", open: true },
      { days: "Sat", hours: "10 am – 2 pm", open: true },
      { days: "Sun", hours: "Closed", open: false },
    ]);
  });
});

describe("parseSupportHours", () => {
  it("defaults garbage to nothing set and rejects bad windows or reply hours", () => {
    expect(parseSupportHours(null)).toEqual({ days: Array(7).fill(null), replyWithinHours: null });
    expect(() => parseSupportHours({ days: [{ open: "18:00", close: "09:00" }] })).toThrow("Sun");
    expect(() => parseSupportHours({ days: [null, { open: "18:00", close: "09:00" }] })).toThrow("Mon: closing time must be after opening time");
    expect(() => parseSupportHours({ days: [null, { open: "09:00", close: "09:00" }] })).toThrow("Mon: closing time must be after opening time");
    expect(() => parseSupportHours({ days: [null, { open: "", close: "18:00" }] })).toThrow("Mon: enter both times");
    expect(() => parseSupportHours({ days: [], replyWithinHours: 0 })).toThrow("Reply time");
    expect(() => parseSupportHours({ days: [], replyWithinHours: 169 })).toThrow("Reply time");
    expect(parseSupportHours({ days: [null, { open: "09:00", close: "18:00" }], replyWithinHours: 1 })).toEqual({
      days: [null, { open: "09:00", close: "18:00" }, null, null, null, null, null],
      replyWithinHours: 1,
    });
  });
});

describe("formatTime", () => {
  it("formats 24h times in 12h copy", () => {
    expect(formatTime("00:00")).toBe("12 am");
    expect(formatTime("09:05")).toBe("9:05 am");
    expect(formatTime("12:00")).toBe("12 pm");
    expect(formatTime("18:00")).toBe("6 pm");
  });
});
