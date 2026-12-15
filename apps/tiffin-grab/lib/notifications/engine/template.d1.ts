import { interpolate } from "@relay/email/interpolate";
import { appendUnsubscribeFooter, missingFooterPreview, withPreviewFooter, type FooterInfo } from "@relay/engine";
import { eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { htmlVars, pickTemplate, type TemplateRow } from "./handlers.pure";

export { appendUnsubscribeFooter, missingFooterPreview, pickTemplate, withPreviewFooter, type FooterInfo, type TemplateRow };

async function loadRows(db: Db, event: string): Promise<TemplateRow[]> {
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

export async function renderEmailForEvent(
  db: Db,
  event: string,
  locale: string,
  vars: Record<string, unknown>,
): Promise<{ subject: string; html: string; text: string } | null> {
  const t = pickTemplate(await loadRows(db, event), "email", locale);
  if (!t || !t.html || !t.text) return null;
  return {
    subject: interpolate(t.subject, vars),
    html: interpolate(t.html, htmlVars(vars)),
    text: interpolate(t.text, vars),
  };
}

export async function renderInAppForEvent(
  db: Db,
  event: string,
  locale: string,
  vars: Record<string, unknown>,
): Promise<{ title: string; body: string } | null> {
  const t = pickTemplate(await loadRows(db, event), "in_app", locale);
  if (!t || !t.body) return null;
  return { title: interpolate(t.subject, vars), body: interpolate(t.body, vars) };
}

export type CampaignContentLoader = typeof loadCampaignContent;

export async function loadCampaignContent(db: Db, campaignId: string): Promise<Omit<TemplateRow, "enabled">[]> {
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

export async function renderCampaignEmail(
  db: Db,
  campaignId: string,
  locale: string,
  vars: Record<string, unknown>,
  // A bulk sender passes a memoised loader so one campaign's rows are read once, not per recipient.
  load: CampaignContentLoader = loadCampaignContent,
): Promise<{
  subject: string;
  html: string;
  text: string;
  attachments: { filename: string; url: string; contentType: string }[];
} | null> {
  const rows = (await load(db, campaignId)).map((r) => ({ ...r, enabled: true }));
  const t = pickTemplate(rows, "email", locale);
  if (!t || !t.html || !t.text) return null;
  return {
    subject: interpolate(t.subject, vars),
    html: interpolate(t.html, htmlVars(vars)),
    text: interpolate(t.text, vars),
    attachments: t.attachments ?? [],
  };
}

export async function renderCampaignText(
  db: Db,
  campaignId: string,
  channel: string,
  locale: string,
  vars: Record<string, unknown>,
): Promise<{ title: string; body: string; providerTemplateId: string | null } | null> {
  const rows = (await loadCampaignContent(db, campaignId)).map((r) => ({ ...r, enabled: true }));
  const t = pickTemplate(rows, channel, locale);
  if (!t || !t.body) return null;
  return {
    title: interpolate(t.subject, vars),
    body: interpolate(t.body, vars),
    providerTemplateId: t.providerTemplateId,
  };
}
