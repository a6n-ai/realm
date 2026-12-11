import { createLogger } from "@foundry/commons/logger";
import type { Env } from "../../env";
import { depsFor } from "../deps";
import { forwardOutbox } from "./forward";

const log = createLogger("outbox");

/** Runs after a request and on the cron. A broken mail setup leaves the rows queued. */
export async function flushOutbox(env: Env): Promise<void> {
  try {
    const { db, mailer } = depsFor(env);
    await forwardOutbox(db, mailer());
  } catch (e) {
    log.error({ error: e instanceof Error ? e.message : String(e) }, "outbox not flushed");
  }
}
