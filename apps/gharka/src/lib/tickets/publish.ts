import type { CrmDb } from "../../db/client";
import type { Env } from "../../env";
import { publishTicketChange } from "../realtime/bus";
import type { TicketChange } from "../realtime/channels";
import type { MessageKind } from "./schemas";

export const MESSAGE_CHANGE: Record<MessageKind, TicketChange> = { reply: "staff_reply", note: "note", customer: "customer_said" };

/**
 * A refused write changed nothing, so it pings nobody. `defer` is the Worker's waitUntil.
 * `ticketId` is null only for a create: a message write returns the message's id, not the ticket's.
 */
export function publishIf<R extends { ok: true; id?: string } | { ok: false }>(
  env: Env,
  db: CrmDb,
  defer: (p: Promise<unknown>) => void,
  res: R,
  change: TicketChange,
  ticketId: string | null,
): R {
  if (res.ok) {
    const id = ticketId ?? res.id;
    if (id) defer(publishTicketChange(env, db, change, id));
  }
  return res;
}
