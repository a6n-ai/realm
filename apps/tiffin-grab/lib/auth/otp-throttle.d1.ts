// better-auth's OTP limit is per IP, so a bot on many IPs can still flood one inbox. Caps per (address, IP), so the real
// customer still gets codes, and per address overall. Counts live in otp_throttle. On D1 the whole check is one atomic batch:
// the bump is a single UPDATE that only touches the rows when every cap passes, so concurrent callers cannot overshoot.
import type { Db } from "@/db/d1/client";
import { makePublicId } from "@foundry/database";

const WINDOW_MS = 60 * 60 * 1000;
const PER_IP = 6;
const PER_ADDRESS = 30;
const newId = makePublicId("otp");

type D1Like = { prepare(q: string): { bind(...v: unknown[]): unknown }; batch(s: unknown[]): Promise<{ results: unknown[] }[]> };

// shortcut: purged on each write, not by cron, so a quiet table keeps its stale rows until the next write.
async function bump(db: Db, keys: { key: string; max: number }[], now: number): Promise<boolean> {
  const d1 = (db as unknown as { $client: D1Like }).$client;
  const names = keys.map((k) => k.key);
  const inList = names.map((_, i) => `?${i + 2}`).join(", ");
  // ?2..?n+1 are the key names; each cap check binds its own key and max after them.
  const passes = keys.map((_, i) => `(SELECT count(*) FROM otp_throttle WHERE key = ?${names.length + 2 + i * 2} AND count < ?${names.length + 3 + i * 2}) = 1`).join(" AND ");
  const stmts = [
    d1.prepare(`DELETE FROM otp_throttle WHERE window_start < ?1 - ${WINDOW_MS}`).bind(now),
    ...keys.map((k) => d1.prepare(`INSERT INTO otp_throttle (id, key, count, window_start) VALUES (?1, ?2, 0, ?3) ON CONFLICT (key) DO NOTHING`).bind(newId(), k.key, now)),
    d1.prepare(`UPDATE otp_throttle SET count = 0, window_start = ?1 WHERE key IN (${inList}) AND window_start < ?1 - ${WINDOW_MS}`).bind(now, ...names),
    d1.prepare(`UPDATE otp_throttle SET count = count + 1 WHERE key IN (${inList}) AND ${passes} RETURNING key`).bind(now, ...names, ...keys.flatMap((k) => [k.key, k.max])),
  ];
  const out = await d1.batch(stmts);
  return (out[out.length - 1]!.results as unknown[]).length === keys.length;
}

export async function allowOtpTo(db: Db, email: string, ip: string | null, now = Date.now()): Promise<boolean> {
  const addr = email.trim().toLowerCase();
  return bump(db, [{ key: addr, max: PER_ADDRESS }, { key: `${addr}|${ip ?? "?"}`, max: PER_IP }], now);
}

/** One hourly counter per key, for public writes with no recipient. Records the hit when under `max`. */
export async function allowHourly(db: Db, key: string, max: number, now = Date.now()): Promise<boolean> {
  return bump(db, [{ key, max }], now);
}
