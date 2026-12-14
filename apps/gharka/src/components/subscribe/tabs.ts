import type { Me } from "../../lib/subscribe/me.fns";

export type Tab = "deliveries" | "support" | "refer" | "account";

/** Nobody signed in gets no tabs; Refer only while the kitchen pays for referrals. */
export function customerTabs(me: Me): Tab[] {
  if (me.state !== "ok") return [];
  return ["deliveries", "support", ...(me.referrals ? (["refer"] as const) : []), "account"];
}
