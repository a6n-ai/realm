"use server";

import { ValidationError } from "@foundry/commons";
import { suppressManually } from "@/lib/notifications/engine/suppression.d1";
import { createLogger } from "@foundry/commons/logger";
import { and, eq, sql } from "drizzle-orm";
import type { ActionResult } from "@/lib/actions/action-result";
import { staffAction } from "@/lib/actions/staff-action.d1";
import { getSession } from "@/lib/auth/session.d1";
import { db } from "@/db/d1/client";
import { messageSuppression } from "@/db/d1/schema";
import { auditEmailBlock } from "@/lib/notifications/block-audit";
import { clearableKind } from "@/lib/notifications/logs-query.d1";
import { commit } from "@/lib/menu/batch.d1";
import { signalOutbox } from "@/lib/notifications/outbox-signal";
import { queueBlockStmt } from "@/lib/relay/blocks.d1";
import { pushBlocks } from "@/lib/wire/relay-runtime.d1";
import { relayRpc } from "@/lib/relay/client";
import { emailViaRelay } from "@/lib/runtime/env";

const OPTS = { guard: { notification: ["write"] }, revalidate: ["/dashboard/notifications/unsubscribed"] } as const;
const NOT_CLEARABLE = "This block can't be cleared here. An opt-out or complaint can only be reversed by the recipient.";
const RELAY_UNAVAILABLE = "We could not update the block list right now. Please try again in a few minutes.";
const log = createLogger("unsubscribed");

// SQL twins of suppressionKind, so each delete judges the reason the row holds as it is removed.
const { reason: stored } = messageSuppression;
const bounced = sql`(${stored} like '%bounce%' or ${stored} like '%undeliverable%')`;
const recipients = sql`(${stored} like '%unsubscribe%' or ${stored} like '%stop%' or ${stored} like '%complaint%')`;

// Only for the log, and the change is already saved: not knowing who must not report it as failed.
const staffId = async () => {
  try {
    const session = await getSession();
    return session?.user.id ?? null;
  } catch {
    return null;
  }
};

async function clearLocal(publicId: string) {
  const deleted = await db
    .delete(messageSuppression)
    .where(and(eq(messageSuppression.id, publicId), sql`not ${recipients} and (${bounced} or ${stored} = 'manual')`))
    .returning({ address: messageSuppression.address });
  if (!deleted.length) throw new ValidationError("This block is gone or can't be cleared here. Reload the page.");
  return deleted[0]!.address;
}

async function clearOnRelay(email: string, kind: "bounce" | "manual") {
  try {
    // A block still queued would put back what is removed here.
    if ((await pushBlocks()).pending) throw new Error("blocks still queued");
    await relayRpc().removeSuppression({ email, reason: kind });
  } catch {
    // The error is neither logged nor returned: it can carry the address.
    log.warn({ reason: kind }, "relay block removal failed");
    throw new ValidationError(RELAY_UNAVAILABLE);
  }
  // "manual" is what toRelayReason calls every reason it does not recognise.
  await db.delete(messageSuppression).where(
    and(
      eq(messageSuppression.channel, "email"),
      sql`lower(trim(${messageSuppression.address})) = ${email}`,
      sql`not ${recipients} and ${kind === "bounce" ? bounced : sql`not ${bounced}`}`,
    ),
  );
}

export async function clearSuppressionAction(publicId: string, address: string, reason: string): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    const kind = clearableKind(reason);
    if (!kind) throw new ValidationError(NOT_CLEARABLE);
    let cleared = address;
    if (!emailViaRelay()) cleared = await clearLocal(publicId);
    else await clearOnRelay(address.trim().toLowerCase(), kind);
    await auditEmailBlock(cleared, "delete", "staff", await staffId());
  });
}

export async function suppressManuallyAction(address: string): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    const result = await suppressManually(db, { address, channel: "email" });
    if ("error" in result) throw new ValidationError(result.error);
    await commit(db, [queueBlockStmt({ email: address, reason: "manual", stream: "marketing", source: "admin", createdAt: Date.now() })], () => new ValidationError("The block could not be queued for Relay. Try again."));
    // Hand the block to Relay now; whatever Relay does not take stays queued for the next tick.
    await pushBlocks();
    await signalOutbox();
    await auditEmailBlock(address, "create", "staff", await staffId());
  });
}
