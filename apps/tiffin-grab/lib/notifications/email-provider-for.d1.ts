import type { EmailProvider } from "@relay/email";
import type { Db } from "@/db/d1/client";
import { getTrackedEmailProvider } from "@/lib/email/provider";
import { getTrackedEmailEventsD1 } from "./tracked-email-events.d1";
import { eventCategory } from "./events";

/** Per-send stream choice, read from settings on every call; undefined means the default provider. */
export async function emailProviderFor(db: Db, event: string): Promise<EmailProvider | undefined> {
  if (!event || eventCategory(event) === "account") return undefined;
  const tracked = getTrackedEmailProvider();
  if (!tracked) return undefined;
  return (await getTrackedEmailEventsD1(db)).includes(event) ? tracked : undefined;
}
