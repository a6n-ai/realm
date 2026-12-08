import { buildHandlers, type ChannelProvider, type SenderTarget } from "@relay/engine";
import type { EmailProvider } from "@relay/email";
import { getEmailProvider, getMarketingEmailProvider } from "@/lib/email/provider";
import { db } from "@/db/client";
import { notifyFrom, notifyReplyTo } from "@/lib/runtime/env";
import { SITES, type Brand } from "@/lib/brand";
import { campaignConfig } from "./campaign-config";
import { notificationTables, usersRef } from "./tables";
import { broadcast } from "./broadcast";
import { emailProviderFor } from "./email-provider-for";

export function emailChannelProvider(pick: (msg: { from?: unknown }) => EmailProvider): ChannelProvider {
  return {
    // The engine sets `from` from senderFor (brand) or the campaign sender;
    // otherwise mail leaves from the transactional sender and config set.
    send: (msg) =>
      pick(msg).send({
        to: { email: msg.to.email! },
        from: msg.from ?? notifyFrom(),
        // Sent from noreply@, so replies need somewhere a person reads.
        replyTo: { email: notifyReplyTo() },
        subject: msg.subject!,
        html: msg.html,
        text: msg.text,
        attachments: msg.attachments,
        headers: msg.headers,
        tags: msg.tags,
      }),
  };
}

/** A brand column or payload value that is not one of ours gets the default sender. */
export function senderFor(target: SenderTarget) {
  const raw = target.kind === "campaign" ? target.campaign.brand : target.row.payload?.brand;
  // TiffinGrab campaigns leave from the campaign sender; its brand sender is the order mail address.
  if (target.kind === "campaign" && raw === "tiffingrab") return undefined;
  return typeof raw === "string" && (SITES as readonly string[]).includes(raw) ? notifyFrom(raw as Brand) : undefined;
}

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
