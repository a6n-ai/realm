import { expect, test } from "vitest";
import { ticketChannels, type TicketChange } from "../channels";

const ids = { ticketId: "tkt_1", organizationId: "org_1", customerUserId: "usr_c" };
const noNotify = expect.stringMatching(/^notify:/);

test("internal note sends no notify", () => {
  expect(ticketChannels("note", ids)).toEqual(["ticket:tkt_1", "tickets:org_1"]);
});

test("staff reply and status notify the customer's user", () => {
  for (const change of ["staff_reply", "status"] as TicketChange[]) {
    expect(ticketChannels(change, ids)).toEqual(["ticket:tkt_1", "tickets:org_1", "notify:usr_c"]);
  }
});

test("no notify without a linked user, and none for customer_message, meta, customer_said, rating", () => {
  expect(ticketChannels("staff_reply", { ...ids, customerUserId: null })).not.toContainEqual(noNotify);
  for (const change of ["customer_message", "meta", "customer_said", "rating"] as TicketChange[]) {
    expect(ticketChannels(change, ids)).not.toContainEqual(noNotify);
  }
});
