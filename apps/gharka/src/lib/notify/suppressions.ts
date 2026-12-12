import type { Env } from "../../env";
import { relayFailure } from "../campaigns/errors";
import { relayCall } from "./relay";

export const BLOCK_PAGE = 25;

export type BlockReason = "unsubscribe" | "bounce" | "complaint" | "manual";
export type Block = {
  email: string;
  reason: BlockReason;
  /** null: every stream. */
  stream: string | null;
  source: string | null;
  campaignName: string | null;
  createdAt: number;
};
export type BlockSummary = Record<"total" | "last30" | "thisMonth", Record<BlockReason, number>>;

type BlockQuery = { search?: string; reasons?: BlockReason[]; sort: "time"; dir: "desc"; offset: number; limit: number };

/** What the Unsubscribed screen asks of Relay, with the app's key already bound. */
export type SuppressionClient = {
  listSuppressions(query: BlockQuery): Promise<{ rows: Block[]; total: number }>;
  suppressionSummary(): Promise<BlockSummary>;
  removeSuppression(input: { email: string; reason: BlockReason }): Promise<{ removed: true }>;
  suppress(input: { email: string; reason: "manual"; stream: "marketing" }): Promise<{ created: boolean }>;
};

const REASONS: readonly BlockReason[] = ["unsubscribe", "bounce", "complaint", "manual"];
const isReason = (r: string | undefined): r is BlockReason => REASONS.includes(r as BlockReason);

export type Refusal = { ok: false; message: string };

export function createSuppressionService(client: SuppressionClient) {
  const attempt = async (fn: () => Promise<unknown>): Promise<{ ok: true } | Refusal> => {
    try {
      await fn();
      return { ok: true };
    } catch (e) {
      return { ok: false, message: relayFailure(e) };
    }
  };

  return {
    async list(input: { q?: string | undefined; reason?: string | undefined; page: number }) {
      const search = input.q?.trim();
      const [found, summary] = await Promise.all([
        client.listSuppressions({
          ...(search ? { search } : {}),
          ...(isReason(input.reason) ? { reasons: [input.reason] } : {}),
          sort: "time",
          dir: "desc",
          offset: (input.page - 1) * BLOCK_PAGE,
          // One extra row says whether another page exists.
          limit: BLOCK_PAGE + 1,
        }),
        client.suppressionSummary(),
      ]);
      return { rows: found.rows.slice(0, BLOCK_PAGE), hasNext: found.rows.length > BLOCK_PAGE, total: found.total, summary, page: input.page };
    },

    /** Relay refuses to lift an unsubscribe or a complaint: only the person can, from the link in a mail. */
    remove: (email: string, reason: BlockReason): Promise<{ ok: true } | Refusal> | Refusal =>
      reason === "unsubscribe" || reason === "complaint"
        ? { ok: false, message: "Only the person can resubscribe, from the link in an email. Ask them to do it." }
        : attempt(() => client.removeSuppression({ email, reason })),

    add: (email: string) => attempt(() => client.suppress({ email: email.trim().toLowerCase(), reason: "manual", stream: "marketing" })),
  };
}

/** Gharka's Relay app as a suppression client; null when Relay is not set up for this kitchen. */
export async function suppressionClient(env: Env): Promise<SuppressionClient | null> {
  const call = await relayCall(env);
  if (!call) return null;
  return {
    listSuppressions: (query) => call("listSuppressions", query),
    suppressionSummary: () => call("suppressionSummary"),
    removeSuppression: (input) => call("removeSuppression", input),
    suppress: (input) => call("suppress", input),
  };
}
