// D1 sibling of forward.ts. The claim transaction (SELECT .. FOR UPDATE SKIP LOCKED + lease stamp) and the lease-guarded settle already live in
// outbox-claim.d1 as single statements; this is the forwarding loop on top. Relay, the renderer and the template overrides are injected: they
// need the RELAY binding, react-email and a read of Relay's settings, none of which belong in a database file.
import { createLogger } from "@foundry/commons/logger";
import type { Db } from "@/db/d1/client";
import type { RelayStream, RelayTemplateOverride } from "./client";
import { overrideKey } from "./overrides";
import { claimDue, nextDueIn, settle, type ClaimedRow, type SettleFields } from "./outbox-claim.d1";
import type { RenderedEmail, RelayRenderRow } from "@/lib/relay/render.pure";

const log = createLogger("relay-forward");
const DEFER_MS = 15_000;
const ATTACHMENT_TIMEOUT_MS = 15_000;
const BATCH = 10;
const BASE_BACKOFF_MS = 30_000;
const MAX_ATTEMPTS = 6;

type Attachment = { filename: string; url: string; contentType: string };
type Payload = { event: string | null; locale: string; vars: Record<string, unknown>; attachments?: Attachment[] };
type Outcome = "sent" | "suppressed" | "failed" | "skipped" | "retry" | "lost";

export type ForwardDeps = {
  render(row: RelayRenderRow, override: RelayTemplateOverride | null): Promise<RenderedEmail | "disabled" | "missing">;
  send(msg: { stream: RelayStream; to: string; subject: string; html: string; text: string; event?: string; idempotencyKey: string; attachments?: { filename: string; contentType: string; content: string }[] }): Promise<{ status: string; messageId: string }>;
  /** Relay's template overrides, or null when unknown (rows then wait instead of sending a template Relay may have turned off). */
  overrides(): Promise<Map<string, RelayTemplateOverride> | null>;
  fetch?: typeof fetch;
  now?: () => number;
};

// Fetched at forward time: the signed url may be stale at enqueue, and a failed fetch retries like an RPC error.
async function fetchAttachments(list: Attachment[], f: typeof fetch) {
  return Promise.all(list.map(async (a) => {
    const res = await f(a.url, { signal: AbortSignal.timeout(ATTACHMENT_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`attachment ${a.filename} fetch ${res.status}`);
    return { filename: a.filename, contentType: a.contentType, content: Buffer.from(await res.arrayBuffer()).toString("base64") };
  }));
}

/** A failed Relay call retries with backoff; the sixth failure is terminal. */
async function retry(db: Db, row: ClaimedRow, lastError: string, now: number): Promise<Outcome> {
  const attempts = row.attempts + 1;
  if (attempts >= MAX_ATTEMPTS) return (await settle(db, row, { status: "failed", attempts, lastError })) ? "failed" : "lost";
  return (await settle(db, row, { attempts, lastError, nextAttemptAt: now + BASE_BACKOFF_MS * 2 ** attempts })) ? "retry" : "lost";
}

async function deliver(db: Db, row: ClaimedRow, overrides: Map<string, RelayTemplateOverride>, d: ForwardDeps): Promise<Outcome> {
  const now = d.now?.() ?? Date.now();
  const payload = row.payload as Payload;
  const event = payload.event ?? "";
  const done = async (fields: SettleFields, ok: Outcome): Promise<Outcome> => ((await settle(db, row, fields)) ? ok : "lost");
  let rendered;
  try {
    rendered = await d.render({ event, locale: payload.locale, vars: payload.vars, stream: row.stream as RelayStream }, overrides.get(overrideKey(event, payload.locale)) ?? overrides.get(overrideKey(event, "en")) ?? null);
  } catch {
    return retry(db, row, "render failed", now);
  }
  // Staff turned the template off, or there is none: the engine skips these too, so no retry.
  if (rendered === "disabled" || rendered === "missing") return done({ status: "skipped", lastError: rendered === "disabled" ? "template disabled" : "template missing" }, "skipped");

  let res;
  try {
    const attachments = await fetchAttachments(payload.attachments ?? [], d.fetch ?? fetch);
    res = await d.send({
      stream: row.stream as RelayStream, to: row.recipientEmail, subject: rendered.subject.replace(/[\r\n]/g, ""), html: rendered.html, text: rendered.text,
      event: payload.event ?? undefined, idempotencyKey: row.idempotencyKey, ...(attachments.length ? { attachments } : {}),
    });
  } catch (err) {
    log.warn({ outboxId: row.id, attempts: row.attempts + 1 }, "relay send failed");
    return retry(db, row, err instanceof Error ? err.message : "relay send failed", now);
  }
  // A duplicate means an earlier attempt reached Relay: same outcome as a fresh send.
  if (res.status === "failed") return done({ status: "failed", lastError: "failed", relayMessageId: res.messageId }, "failed");
  const status = res.status === "suppressed" ? "suppressed" : "sent";
  return done({ status, relayMessageId: res.messageId, sentAt: now, lastError: null }, status);
}

/** Hands due relay_outbox rows to Relay. Returns how many reached a terminal state and the wait until the next pending row is due. */
export async function forwardRelayOutbox(db: Db, d: ForwardDeps, limit = BATCH): Promise<{ sent: number; failed: number; retryAfterMs: number | null }> {
  const now = d.now?.() ?? Date.now();
  const claimed = await claimDue(db, limit, now);
  let sent = 0;
  let failed = 0;
  if (claimed.length) {
    const overrides = await d.overrides();
    if (overrides) {
      for (const row of claimed) {
        const outcome = await deliver(db, row, overrides, d);
        if (outcome === "sent") sent++;
        else if (outcome === "failed") failed++;
      }
    } else {
      for (const row of claimed) await settle(db, row, { nextAttemptAt: now + DEFER_MS });
    }
  }
  return { sent, failed, retryAfterMs: await nextDueIn(db, now) };
}
