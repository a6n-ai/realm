import { dateTimeFormat } from "@foundry/commons/util/intl-format";
import { OptimoRouteError } from "./client";

export function inWindow(nowMs: number, timezone: string, window: { start: string; end: string }): boolean {
  const hhmm = dateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .format(nowMs);
  return hhmm >= window.start && hhmm < window.end;
}

/** Only a success=false body (HTTP 200, not retryable) means OptimoRoute rejected the tag. */
export function shouldResetTag(err: unknown): boolean {
  return err instanceof OptimoRouteError && !err.retryable && err.status === 200;
}
