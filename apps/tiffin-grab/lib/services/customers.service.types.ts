import type { SendState } from "@/lib/notifications/send-state";


export type CustomerRow = {
  publicId: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  latestStatus: string | null;
  latestOrderAt: number | null;
  /** All orders the customer placed, cancelled included. */
  orderCount: number;
  /** Sum of settled payments (PAID) across all their orders, as a numeric string. Null without finance:read. */
  totalPaid: string | null;
  /** Complimentary tiffins staff gave across all orders. */
  freeTiffins: number;
  cancelledOrders: number;
  /** ISO date of the last tiffin OptimoRoute or staff confirmed delivered. */
  lastDelivered: string | null;
  // True once they've proven the email (invite link, checkout verify link, or
  // an email-code sign-in) — i.e. they've used the account. Not "has a
  // password": customers sign in by email code and may never set one.
  joined: boolean;
  /** Latest welcome email and latest menu reminder, for the row's status icons. */
  lastInvite: SendState | null;
  lastReminder: SendState | null;
};
