import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { allowHourly, allowOtpTo } from "../otp-throttle.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

describe("otp caps on D1", () => {
  it("caps one IP at 6 and leaves another IP free", async () => {
    for (let i = 0; i < 6; i++) expect(await allowOtpTo(h.db, "t6-a@target.ca", "6.6.6.6")).toBe(true);
    expect(await allowOtpTo(h.db, "T6-A@target.ca", "6.6.6.6")).toBe(false);
    expect(await allowOtpTo(h.db, "t6-a@target.ca", "1.2.3.4")).toBe(true);
  });

  it("caps an address at 30 across IPs, even concurrently", async () => {
    const r = await Promise.all(Array.from({ length: 40 }, (_, i) => allowOtpTo(h.db, "t6-b@target.ca", `10.0.0.${i}`)));
    expect(r.filter(Boolean)).toHaveLength(30);
  });

  it("refused attempts from one IP do not lock the address", async () => {
    for (let i = 0; i < 6; i++) expect(await allowOtpTo(h.db, "t6-d@target.ca", "6.6.6.6")).toBe(true);
    for (let i = 0; i < 50; i++) expect(await allowOtpTo(h.db, "t6-d@target.ca", "6.6.6.6")).toBe(false);
    expect(await allowOtpTo(h.db, "t6-d@target.ca", "1.2.3.4")).toBe(true);
  });

  it("resets an expired window", async () => {
    for (let i = 0; i < 6; i++) await allowOtpTo(h.db, "t6-c@target.ca", "6.6.6.6");
    await h.d1.exec(`update otp_throttle set window_start = 1 where key like 't6-c%'`);
    expect(await allowOtpTo(h.db, "t6-c@target.ca", "6.6.6.6")).toBe(true);
  });

  it("purges windows that have expired on the next write", async () => {
    await h.d1.exec(`insert into otp_throttle (id, key, count, window_start) values ('otp_stale', 't6-stale', 3, 1)`);
    await allowOtpTo(h.db, "t6-purge@target.ca", "9.9.9.9");
    expect((await h.d1.prepare(`select count(*) n from otp_throttle where key = 't6-stale'`).first<{ n: number }>())!.n).toBe(0);
  });

  it("allowHourly counts one key and refuses past max, concurrently", async () => {
    const r = await Promise.all(Array.from({ length: 12 }, () => allowHourly(h.db, "t6-hourly", 5)));
    expect(r.filter(Boolean)).toHaveLength(5);
  });
});
