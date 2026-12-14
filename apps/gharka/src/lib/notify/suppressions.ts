import type { Env } from "../../env";
import { relayFailure } from "../campaigns/errors";
import { pageAt } from "../paging";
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
  importSuppressions(rows: { email: string; reason: "manual"; stream: "marketing"; source: "admin"; createdAt: number }[]): Promise<{ accepted: number; rejected: number[] }>;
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
      const at = (page: number) =>
        client.listSuppressions({
          ...(search ? { search } : {}),
          ...(isReason(input.reason) ? { reasons: [input.reason] } : {}),
          sort: "time",
          dir: "desc",
          offset: (page - 1) * BLOCK_PAGE,
          limit: BLOCK_PAGE,
        });
      let [found, summary] = await Promise.all([at(input.page), client.suppressionSummary()]);
      const { page, pages } = pageAt(found.total, input.page, BLOCK_PAGE);
      // Relay only says how many there are once asked, so a page past the end takes a second call.
      if (page !== input.page) found = await at(page);
      return { rows: found.rows, page, pages, total: found.total, summary };
    },

    /** Relay refuses to lift an unsubscribe or a complaint: only the person can, from the link in a mail. */
    remove: (email: string, reason: BlockReason): Promise<{ ok: true } | Refusal> | Refusal =>
      reason === "unsubscribe" || reason === "complaint"
        ? { ok: false, message: "Only the person can resubscribe, from the link in an email. Ask them to do it." }
        : attempt(() => client.removeSuppression({ email, reason })),

    // Imported, not suppressed: only an import can mark the block as staff's, also over one the customer set.
    add: (email: string) =>
      attempt(async () => {
        const { rejected } = await client.importSuppressions([{ email: email.trim().toLowerCase(), reason: "manual", stream: "marketing", source: "admin", createdAt: Date.now() }]);
        if (rejected.length) throw new Error("Relay rejected the address");
      }),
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
    importSuppressions: (rows) => call("importSuppressions", rows),
  };
}
