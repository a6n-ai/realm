import { interpolate } from "@relay/email/interpolate";
import {
  appendUnsubscribeFooter,
  buildUnsubscribeUrl,
  listUnsubscribeHeaders,
  type Channel,
  type ChannelProvider,
} from "@relay/engine";
import { eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import {
  htmlVars,
  memoFor,
  payloadParts,
  pickTemplate,
  resolveRecipientAddress,
  type LoadUser,
  type TemplateRow,
} from "./handlers.pure";
import { buildOneClickUnsubscribeUrl } from "./unsubscribe.pure";

export { resolveRecipientAddress };

export type OutboxRow = typeof s.notificationOutbox.$inferSelect;

interface BroadcastInput {
  userId: string;
  publicId: string;
  event: string | null;
  title: string;
  body: string;
  href: string | null;
}

type BroadcastFn = (input: BroadcastInput) => Promise<void>;

export interface CampaignRow {
  id: string;
  publicId: string;
  name: string;
  systemKey: string | null;
  brand: string | null;
}

export type SenderTarget = { kind: "event"; row: OutboxRow } | { kind: "campaign"; campaign: CampaignRow };

export type ChannelHandler = (row: OutboxRow) => Promise<{ providerMessageId: string } | null>;

export interface HandlerDeps {
  providers: Partial<Record<Channel, ChannelProvider>>;
  /**
   * Routes a non-campaign email event to another provider (e.g. a separate SES
   * stream). Undefined falls back to `providers.email`. Campaign mail never uses it.
   */
  emailProviderFor?: (event: string) => ChannelProvider | undefined | Promise<ChannelProvider | undefined>;
  broadcast: BroadcastFn;
  /**
   * Per-send sender override. `kind: "event"` carries the outbox row (payload
   * included); `kind: "campaign"` carries the campaign row (no payload). A value
   * sets From and the unsubscribe footer's sender name; undefined keeps
   * `campaigns.sender`. Return undefined for a null brand and for system
   * campaigns, and only return addresses verified on whichever provider sends
   * (`emailProviderFor` included), or the provider rejects the send.
   */
  senderFor?: (target: SenderTarget) => { email: string; name: string } | undefined;
  /**
   * The footer every commercial message must carry. Omitted,
   * campaign rows are skipped rather than sent without an unsubscribe link.
   */
  campaigns?: {
    unsubscribe: { baseUrl: string; secret: string };
    /** `email` set → marketing mail goes From it, keeping its reputation off transactional mail. */
    sender: { name: string; postalAddress: string; email?: string };
  };
}

const ATTACHMENT_TIMEOUT_MS = 15_000;
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

async function fetchAttachments(
  refs: { filename: string; url: string; contentType: string }[],
): Promise<{ filename: string; content: string; contentType: string }[]> {
  return Promise.all(
    refs.map(async (r) => {
      const res = await fetch(r.url, { signal: AbortSignal.timeout(ATTACHMENT_TIMEOUT_MS) });
      if (!res.ok) throw new Error(`attachment ${r.filename}: HTTP ${res.status}`);
      if (Number(res.headers?.get("content-length") ?? 0) > MAX_ATTACHMENT_BYTES) throw new Error(`attachment ${r.filename}: too large`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.byteLength > MAX_ATTACHMENT_BYTES) throw new Error(`attachment ${r.filename}: too large`);
      return { filename: r.filename, content: buf.toString("base64"), contentType: r.contentType };
    }),
  );
}

// Local D1 template reads (template.d1.ts belongs to batch E2).
async function loadEventTemplates(db: Db, event: string): Promise<TemplateRow[]> {
  const t = s.notificationTemplate;
  return db
    .select({
      channel: t.channel,
      locale: t.locale,
      subject: t.subject,
      body: t.body,
      html: t.html,
      text: t.text,
      providerTemplateId: t.providerTemplateId,
      enabled: t.enabled,
    })
    .from(t)
    .where(eq(t.event, event as typeof t.$inferSelect.event));
}

async function renderEmailForEvent(
  db: Db,
  event: string,
  locale: string,
  vars: Record<string, unknown>,
): Promise<{ subject: string; html: string; text: string } | null> {
  const t = pickTemplate(await loadEventTemplates(db, event), "email", locale);
  if (!t || !t.html || !t.text) return null;
  return {
    subject: interpolate(t.subject, vars),
    html: interpolate(t.html, htmlVars(vars)),
    text: interpolate(t.text, vars),
  };
}

async function renderInAppForEvent(
  db: Db,
  event: string,
  locale: string,
  vars: Record<string, unknown>,
): Promise<{ title: string; body: string } | null> {
  const t = pickTemplate(await loadEventTemplates(db, event), "in_app", locale);
  if (!t || !t.body) return null;
  return { title: interpolate(t.subject, vars), body: interpolate(t.body, vars) };
}

async function loadCampaignContentRows(db: Db, campaignId: string): Promise<Omit<TemplateRow, "enabled">[]> {
  const c = s.campaignContent;
  return db
    .select({
      channel: c.channel,
      locale: c.locale,
      subject: c.subject,
      body: c.body,
      html: c.html,
      text: c.text,
      providerTemplateId: c.providerTemplateId,
      attachments: c.attachments,
    })
    .from(c)
    .where(eq(c.campaignId, campaignId));
}

async function renderCampaignEmail(
  db: Db,
  campaignId: string,
  locale: string,
  vars: Record<string, unknown>,
  load: (campaignId: string) => Promise<Omit<TemplateRow, "enabled">[]>,
): Promise<{
  subject: string;
  html: string;
  text: string;
  attachments: { filename: string; url: string; contentType: string }[];
} | null> {
  const rows = (await load(campaignId)).map((r) => ({ ...r, enabled: true }));
  const t = pickTemplate(rows, "email", locale);
  if (!t || !t.html || !t.text) return null;
  return {
    subject: interpolate(t.subject, vars),
    html: interpolate(t.html, htmlVars(vars)),
    text: interpolate(t.text, vars),
    attachments: t.attachments ?? [],
  };
}

async function renderCampaignText(
  db: Db,
  campaignId: string,
  channel: string,
  locale: string,
  vars: Record<string, unknown>,
): Promise<{ title: string; body: string; providerTemplateId: string | null } | null> {
  const rows = (await loadCampaignContentRows(db, campaignId)).map((r) => ({ ...r, enabled: true }));
  const t = pickTemplate(rows, channel, locale);
  if (!t || !t.body) return null;
  return {
    title: interpolate(t.subject, vars),
    body: interpolate(t.body, vars),
    providerTemplateId: t.providerTemplateId,
  };
}

export function buildHandlers(db: Db, deps: HandlerDeps): Record<Channel, ChannelHandler | undefined> {
  // A campaign send drains as hundreds of rows through these handlers: read each campaign's content
  // and system key once. Bounded to 60 s in case a caller keeps the handlers past one drain.
  const once = memoFor(60_000);
  const campaignContent = (campaignId: string) =>
    once(`content:${campaignId}`, () => loadCampaignContentRows(db, campaignId));
  const campaignRow = (campaignId: string) =>
    once(`campaign:${campaignId}`, async (): Promise<CampaignRow | undefined> => {
      const [c] = await db
        .select({
          id: s.campaign.id,
          publicId: s.campaign.id,
          name: s.campaign.name,
          systemKey: s.campaign.systemKey,
          brand: s.campaign.brand,
        })
        .from(s.campaign)
        .where(eq(s.campaign.id, campaignId))
        .limit(1);
      return c;
    });
  const campaignSystemKey = async (campaignId: string) => (await campaignRow(campaignId))?.systemKey ?? null;

  const { providers, broadcast } = deps;

  const loadUser: LoadUser = async (id) => {
    const [row] = await db
      .select({
        email: s.users.email,
        phone: s.users.phone,
        locale: s.users.locale,
      })
      .from(s.users)
      .where(eq(s.users.id, id))
      .limit(1);
    if (!row) return undefined;
    return {
      email: row.email ?? null,
      phone: row.phone ?? null,
      locale: row.locale ?? "en",
    };
  };

  const inApp: ChannelHandler = async (row) => {
    if (row.recipientId === null) return null; // no feed without an account
    const { href, vars } = payloadParts(row.payload);
    const user = await loadUser(row.recipientId);
    const locale = user?.locale ?? "en";
    // A campaign row carries no event and empty payload title/body — its copy
    // lives in campaign_content, so rendering from the payload would insert a
    // blank feed row.
    const rendered =
      row.campaignId && deps.campaigns
        ? await renderCampaignText(db, row.campaignId, "in_app", locale, vars)
        : row.event
          ? await renderInAppForEvent(db, row.event, locale, vars)
          : { title: row.payload.title as string, body: row.payload.body as string };
    if (!rendered) return null;

    const [n] = await db
      .insert(s.notifications)
      .values({
        userId: row.recipientId,
        event: row.event,
        title: rendered.title,
        body: rendered.body,
        href,
      })
      .returning({ publicId: s.notifications.id });

    // Publish-after-commit: the feed row is durable above; the live ping is best-effort.
    await broadcast({
      userId: row.recipientId,
      publicId: n!.publicId,
      event: row.event,
      title: rendered.title,
      body: rendered.body,
      href,
    });

    return { providerMessageId: n!.publicId };
  };

  const viaProvider = (channel: Channel): ChannelHandler | undefined => {
    const provider = providers[channel];
    if (!provider) return undefined;
    return async (row) => {
      const { vars, attachments: rowAttachments } = payloadParts(row.payload);
      const target = await resolveRecipientAddress(row, channel, loadUser);
      if (!target) return null;

      if (channel === "email") {
        let rendered: { subject: string; html: string; text: string } | null = null;
        let marketing = false;
        let headers: Record<string, string> | undefined;
        let attachmentRefs: { filename: string; url: string; contentType: string }[] = rowAttachments;
        let senderTarget: SenderTarget | undefined;
        if (deps.senderFor) {
          if (row.campaignId && deps.campaigns) {
            const campaign = await campaignRow(row.campaignId);
            if (campaign) senderTarget = { kind: "campaign", campaign };
          } else senderTarget = { kind: "event", row };
        }
        const override = senderTarget ? deps.senderFor!(senderTarget) : undefined;
        if (row.campaignId && deps.campaigns) {
          const base = await renderCampaignEmail(db, row.campaignId, target.locale, vars, campaignContent);
          if (base) {
            // A system campaign keeps the footer but leaves from the transactional sender.
            marketing = !(await campaignSystemKey(row.campaignId));
            attachmentRefs = [...base.attachments, ...rowAttachments];
            const { unsubscribe, sender } = deps.campaigns;
            headers = listUnsubscribeHeaders(
              buildOneClickUnsubscribeUrl(unsubscribe.baseUrl, unsubscribe.secret, target.address, row.campaignId),
            );
            rendered = {
              subject: base.subject,
              ...appendUnsubscribeFooter(base, {
                url: buildUnsubscribeUrl(unsubscribe.baseUrl, unsubscribe.secret, target.address, row.campaignId as unknown as bigint),
                sender: override?.name ?? sender.name,
                address: sender.postalAddress,
              }),
            };
          }
        } else if (row.event) {
          const base = await renderEmailForEvent(db, row.event, target.locale, vars);
          // Event-template rows can carry kind: "marketing" too (e.g. abandoned-cart/
          // checkout recovery emails) — CASL requires the same footer they'd get via
          // the campaign path, so this is keyed on kind, not on how the row was queued.
          if (base && row.kind === "marketing" && deps.campaigns) {
            marketing = true;
            const { unsubscribe, sender } = deps.campaigns;
            headers = listUnsubscribeHeaders(
              buildOneClickUnsubscribeUrl(unsubscribe.baseUrl, unsubscribe.secret, target.address),
            );
            rendered = {
              subject: base.subject,
              ...appendUnsubscribeFooter(base, {
                url: buildUnsubscribeUrl(unsubscribe.baseUrl, unsubscribe.secret, target.address),
                sender: override?.name ?? sender.name,
                address: sender.postalAddress,
              }),
            };
          } else {
            // A marketing row must never go out without the unsubscribe footer: fail closed when campaigns config is absent.
            rendered = row.kind === "marketing" ? null : base;
          }
        }
        if (!rendered) return null; // no DB template → don't send
        const marketingEmail = marketing ? deps.campaigns?.sender.email : undefined;
        const emailSender = row.campaignId
          ? provider
          : ((await deps.emailProviderFor?.(row.event ?? "")) ?? provider);
        return emailSender.send({
          to: { email: target.address },
          from: override ?? (marketingEmail ? { email: marketingEmail, name: deps.campaigns!.sender.name } : undefined),
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
          headers,
          // Campaign Delivery/Open/Click are counted by SES into CloudWatch on this tag, not by webhook.
          tags: row.campaignId ? { campaign: String(row.campaignId) } : undefined,
          stream: marketing ? "marketing" : undefined,
          attachments: attachmentRefs.length > 0 ? await fetchAttachments(attachmentRefs) : undefined,
        });
      }

      // sms / whatsapp: body text plus an optional provider-side template id.
      if (row.campaignId && deps.campaigns) {
        const c = await renderCampaignText(db, row.campaignId, channel, target.locale, vars);
        if (!c) return null;
        return provider.send({
          to: { phone: target.address },
          text: c.body,
          providerTemplateId: c.providerTemplateId ?? undefined,
          vars,
        });
      }
      const rendered = row.event ? await renderInAppForEvent(db, row.event, target.locale, vars) : null;
      if (!rendered) return null;
      return provider.send({ to: { phone: target.address }, text: rendered.body, vars });
    };
  };

  return {
    in_app: inApp,
    email: viaProvider("email"),
    sms: viaProvider("sms"),
    whatsapp: viaProvider("whatsapp"),
  };
}
