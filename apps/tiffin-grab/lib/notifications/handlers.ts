import { buildHandlers } from "@relay/engine";
import { getEmailProvider, getMarketingEmailProvider } from "@/lib/email/provider";
import { db } from "@/db/client";
import { campaignConfig } from "./campaign-config";
import { notificationTables, usersRef } from "./tables";
import { broadcast } from "./broadcast";
import { emailProviderFor } from "./email-provider-for";
import { emailChannelProvider, senderFor } from "./email-channel";

export { emailChannelProvider, senderFor };

export async function buildAppHandlers() {
  return buildHandlers({
    db,
    tables: notificationTables,
    users: usersRef,
    providers: {
      email: emailChannelProvider((msg) => (msg.from ? getMarketingEmailProvider() : getEmailProvider())),
    },
    emailProviderFor: async (event) => {
      const tracked = await emailProviderFor(event);
      return tracked && emailChannelProvider(() => tracked);
    },
    broadcast,
    senderFor,
    campaigns: await campaignConfig(),
  });
}
