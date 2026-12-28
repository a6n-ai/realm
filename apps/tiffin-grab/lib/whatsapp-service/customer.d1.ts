// What the customer's own pages know about WhatsApp self-service. Never the WhatsApp ID, the linked phone or a setting.
import { createLogger } from "@foundry/commons/logger";
import type { Db } from "@/db/d1/client";
import { siteForPlanType } from "@/lib/brand";
import { manageHref } from "./config.d1";
import { isLinked } from "./linking.d1";

const log = createLogger("whatsapp-service");

/** Null when the read fails: these pages must open without it. */
async function optional<T>(read: string, run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch (e) {
    // By name only: a database error lists the statement's values.
    log.error({ read, error: e instanceof Error ? e.name : "unknown" }, "whatsapp page data failed");
    return null;
  }
}

/** Self-service is TiffinGrab only, so there is no link on a HealthGrab page or while the switch is off. */
const hrefFor = async (db: Db, planType: string) => (siteForPlanType(planType) === "tiffingrab" ? manageHref(db) : null);

export const planWhatsApp = async (db: Db, planType: string): Promise<{ href: string | null }> => ({
  href: await optional("plan", () => hrefFor(db, planType)),
});

export const accountWhatsApp = (db: Db, userId: string, mode: () => Promise<string>): Promise<{ href: string | null; connected: boolean } | null> =>
  optional("account", async () => {
    const [href, connected] = await Promise.all([mode().then((m) => hrefFor(db, m)), isLinked(db, userId)]);
    return { href, connected };
  });
