import { getEmailProvider, getMarketingEmailProvider } from "@/lib/email/provider";
import type { Db } from "@/db/d1/client";
import { campaignConfig } from "./campaign-config.d1";
import { broadcast } from "./broadcast.d1";
import { emailProviderFor } from "./email-provider-for.d1";
import { emailChannelProvider, senderFor } from "./email-channel";
import { buildHandlers } from "./engine/handlers.d1";

export { emailChannelProvider, senderFor };

/** Always passes the campaigns footer config when it exists: marketing mail never goes out without it (the engine skips such rows otherwise). */
export async function buildAppHandlers(db: Db) {
  return buildHandlers(db, {
    providers: {
      email: emailChannelProvider((msg) => (msg.from ? getMarketingEmailProvider() : getEmailProvider())),
    },
    emailProviderFor: async (event) => {
      const tracked = await emailProviderFor(db, event);
      return tracked && emailChannelProvider(() => tracked);
    },
    broadcast,
    senderFor,
    campaigns: await campaignConfig(db),
  });
}
