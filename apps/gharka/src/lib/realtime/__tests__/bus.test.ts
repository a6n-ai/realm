import { memoryBus } from "@foundry/realtime/server";
import { env } from "cloudflare:test";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { orgStmt, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { publishTicketChange, realtimeBus, realtimeConfig } from "../bus";

const NOW = Date.parse("2026-12-08T06:00:00Z");
const configured = { ...env, REALTIME_URL: "https://rt.test", REALTIME_SECRET: "s".repeat(32) };
const logged = () => vi.spyOn(console, "error").mockImplementation(() => {});

beforeAll(applyMigrations);
beforeEach(async () => {
  await env.DB.batch([
    orgStmt(),
    env.DB.prepare("delete from tickets where id = 'tkt_bus'"),
    env.DB.prepare("delete from customers where id = 'cus_bus'"),
    env.DB.prepare("delete from users where id = 'usr_bus'"),
    env.DB.prepare("insert into users (id, name, email, status, created_at, updated_at) values ('usr_bus', 'B', 'bus@x.io', 'active', ?, ?)").bind(NOW, NOW),
    env.DB.prepare("insert into customers (id, organization_id, user_id, name, created_at, updated_at) values ('cus_bus', ?, 'usr_bus', 'B', ?, ?)").bind(TEST_ORG, NOW, NOW),
    env.DB.prepare("insert into tickets (id, organization_id, customer_id, subject, category, last_message_at, created_at, updated_at) values ('tkt_bus', ?, 'cus_bus', 'S', 'delivery', ?, ?, ?)").bind(TEST_ORG, NOW, NOW, NOW),
  ]);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("a change is published to the ticket, the org and the customer's user", async () => {
  const sent: unknown[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(init.body as string));
    return new Response("ok");
  });
  await publishTicketChange(configured, getDb(env), "staff_reply", "tkt_bus");
  expect(sent).toEqual(["ticket:tkt_bus", `tickets:${TEST_ORG}`, "notify:usr_bus"].map((channel) => ({ channel, event: { type: "message", channel } })));
});

test("a failed publish resolves and logs", async () => {
  const error = logged();
  vi.stubGlobal("fetch", async () => {
    throw new Error("down");
  });
  await expect(publishTicketChange(configured, getDb(env), "staff_reply", "tkt_bus")).resolves.toBeUndefined();
  expect(error).toHaveBeenCalledWith("realtime publish", expect.any(Error));
});

test("a failed lookup resolves and logs", async () => {
  const error = logged();
  const broken = { all: () => Promise.reject(new Error("db down")) } as unknown as ReturnType<typeof getDb>;
  await expect(publishTicketChange(configured, broken, "note", "tkt_bus")).resolves.toBeUndefined();
  expect(error).toHaveBeenCalledWith("realtime publish", expect.any(Error));
});

test("production without a secret logs 'realtime not configured' and falls back", async () => {
  const error = logged();
  // A Secrets Store binding may reject, not only come back empty.
  for (const secret of [undefined, { get: () => Promise.reject(new Error("not found")) }]) {
    expect(await realtimeConfig({ ...configured, REALTIME_SECRET: secret })).toBeNull();
  }
  expect(error).toHaveBeenCalledTimes(2);
  expect(error).toHaveBeenCalledWith("realtime not configured");
  expect(await realtimeBus({ ...configured, REALTIME_SECRET: undefined })).toBe(memoryBus);
});
