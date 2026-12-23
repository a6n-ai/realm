import type { ChannelProvider } from "@relay/engine";
import type { EmailProvider } from "@relay/email";
import { notifyFrom, notifyReplyTo } from "@/lib/runtime/env";
import { SITES, type Brand } from "@/lib/brand";
import { campaignSender } from "./campaign-sender";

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
type SenderTargetLike = { kind: "campaign"; campaign: { brand: string | null } } | { kind: "event"; row: { payload: unknown } };

export function senderFor(target: SenderTargetLike) {
  const raw = target.kind === "campaign" ? target.campaign.brand : (target.row.payload as { brand?: unknown } | null)?.brand;
  if (target.kind === "campaign") return campaignSender(raw);
  return typeof raw === "string" && (SITES as readonly string[]).includes(raw) ? notifyFrom(raw as Brand) : undefined;
}
