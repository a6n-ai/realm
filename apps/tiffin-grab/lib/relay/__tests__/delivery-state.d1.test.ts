import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { deliveryState, engineStatus, relaySendState, sentKeysWithPrefix } from "../delivery-state.d1";

let h: Awaited<ReturnType<typeof openD1>>;

beforeAll(async () => {
  h = await openD1();
  await h.db.insert(s.relayOutbox).values([
    {
      idempotencyKey: "rem_1:ord_1:email",
      recipientEmail: "a@x.com",
      stream: "transactional",
      payload: {},
      status: "sent",
      sentAt: 100_000,
      nextAttemptAt: 0,
    },
    {
      idempotencyKey: "rem_1:ord_2:email",
      recipientEmail: "b@x.com",
      stream: "transactional",
      payload: {},
      status: "skipped",
      lastError: "template disabled",
      nextAttemptAt: 0,
    },
    {
      idempotencyKey: "rem_10:ord_3:email",
      recipientEmail: "c@x.com",
      stream: "transactional",
      payload: {},
      status: "pending",
      nextAttemptAt: 0,
    },
  ] as never);
});

afterAll(async () => {
  await h.close();
});

describe("delivery-state.d1", () => {
  it("reads local outbox rows without RPC and escapes underscore prefix matches", async () => {
    const keys = await sentKeysWithPrefix(h.db, "rem_1:");
    expect([...keys].sort()).toEqual(["rem_1:ord_1", "rem_1:ord_2"]);

    const states = await deliveryState(h.db, ["rem_1:ord_1:email", "rem_1:ord_2:email"]);
    expect(states.get("rem_1:ord_1:email")?.status).toBe("sent");
    expect(engineStatus("skipped")).toBe("sent");
    expect(relaySendState({ status: "skipped", at: 50, deliveredAt: null, openedAt: null, key: "rem_1:ord_2:email" }, states)).toEqual({
      status: "sent",
      at: 50,
      deliveredAt: null,
      openedAt: null,
    });
  });
});
