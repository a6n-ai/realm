// Relay forwarding and block pushes as the tick and the outbox signal call them: the PG names, bound to the Worker's D1 database.
import { count } from "drizzle-orm";
import { db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { relayRpc, type RelayStream } from "@/lib/relay/client";
import { forwardRelayOutbox as forwardD1 } from "@/lib/relay/forward.d1";
import { pushBlocks as pushBlocksD1 } from "@/lib/relay/blocks.d1";
import { getTemplateOverrides } from "@/lib/relay/overrides";
import { renderRelayEmail } from "@/lib/relay/render.d1";

export const forwardRelayOutbox = (limit?: number) =>
  forwardD1(
    db,
    {
      render: (row, override) => renderRelayEmail(db, row, override),
      send: (msg) => relayRpc().send({ ...msg, stream: msg.stream as RelayStream }),
      overrides: getTemplateOverrides,
    },
    limit,
  );
export const pushBlocks = (maxBatches?: number) => pushBlocksD1(db, maxBatches);
/** Whether any block is still queued for Relay. */
export const blocksPending = async () => (await db.select({ n: count() }).from(s.relayBlockQueue))[0]!.n > 0;
