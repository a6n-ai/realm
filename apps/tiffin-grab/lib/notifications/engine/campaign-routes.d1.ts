import { makePublicId } from "@foundry/database";
import {
  CAMPAIGN_VARIABLES,
  campaignChecklist,
  createCampaignSchema,
  prepareEmailContent,
  setCampaignBrandSchema,
  setCampaignContentSchema,
  updateCampaignAudienceSchema,
  type AudienceBreakdown,
  type AudienceDef,
} from "@relay/engine";
import { and, desc, eq, inArray, lte, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { chunks, commit, guard, type Stmt } from "@/lib/menu/batch.d1";
import { resolveAudienceDetailed, type AudienceDeps } from "./audience.d1";
import { materializeCampaign } from "./campaign.d1";
import { scheduleDecision, type ChecklistItem, type RouteError } from "./campaign-routes.pure";

export {
  createCampaignSchema,
  scheduleDecision,
  setCampaignBrandSchema,
  setCampaignContentSchema,
  updateCampaignAudienceSchema,
};

const newCampaignId = makePublicId("cam");

export interface CampaignRouteDeps {
  resolveSegment: AudienceDeps["resolveSegment"];
  now?: number;
  mailingCountry?: string;
}

export interface CampaignListRow {
  publicId: string;
  name: string;
  channels: string[];
  status: string;
  scheduledAt: number | null;
  sentAt: number | null;
  counts: Record<string, number>;
  createdAt: number;
  brand?: string | null;
}

export async function listCampaigns(db: Db): Promise<CampaignListRow[]> {
  return db
    .select({
      publicId: s.campaign.id,
      name: s.campaign.name,
      channels: s.campaign.channels,
      status: s.campaign.status,
      scheduledAt: s.campaign.scheduledAt,
      sentAt: s.campaign.sentAt,
      counts: s.campaign.counts,
      createdAt: s.campaign.createdAt,
      brand: s.campaign.brand,
    })
    .from(s.campaign)
    .orderBy(desc(s.campaign.createdAt), sql`${s.campaign}.rowid desc`);
}

interface CreateCampaignInput {
  name: string;
  channels: string[];
  audience: AudienceDef;
  scheduledAt?: number | null;
  brand?: string | null;
}

export async function createCampaign(
  db: Db,
  input: CreateCampaignInput,
): Promise<{ publicId: string }> {
  const [row] = await db
    .insert(s.campaign)
    .values({
      name: input.name,
      channels: input.channels as typeof s.campaign.$inferInsert.channels,
      audience: input.audience,
      // A campaign with a time is scheduled; without one it stays a draft until
      // someone presses Send.
      status: input.scheduledAt ? "scheduled" : "draft",
      scheduledAt: input.scheduledAt ?? null,
      brand: input.brand ?? null,
    })
    .returning({ publicId: s.campaign.id });
  return { publicId: row!.publicId };
}

interface SetCampaignContentInput {
  channel: string;
  locale: string;
  subject: string;
  body?: string;
  html?: string;
  preheader?: string;
  providerTemplateId?: string;
  attachments?: { filename: string; url: string; contentType: string }[];
  revision?: number;
}

type PreparedLint = ReturnType<typeof prepareEmailContent>["lint"];

export async function setCampaignContent(
  db: Db,
  campaignPublicId: string,
  input: SetCampaignContentInput,
): Promise<{ revision: number; removed: string[]; lint: PreparedLint } | { error: string; status: number }> {
  const [row] = await db
    .select({ id: s.campaign.id, status: s.campaign.status, systemKey: s.campaign.systemKey })
    .from(s.campaign)
    .where(eq(s.campaign.id, campaignPublicId))
    .limit(1);
  if (!row) return { error: "Campaign not found", status: 404 };
  // Editing copy after the outbox rows exist would not change what was sent,
  // and would make the stored content disagree with the delivered message.
  // A system campaign is the exception: its content is the template for every
  // future run.
  if (!row.systemKey && row.status !== "draft" && row.status !== "scheduled") {
    return { error: "Content can only be edited while a campaign is draft or scheduled", status: 409 };
  }

  let html: string | null = null;
  let text: string | null = null;
  let removed: string[] = [];
  let lint: PreparedLint = [];
  if (input.channel === "email") {
    if (!input.html) return { error: "Email content needs html", status: 400 };
    const prepared = prepareEmailContent({
      html: input.html,
      preheader: input.preheader ?? "",
      subject: input.subject,
      source: input.body ?? "",
      known: CAMPAIGN_VARIABLES,
    });
    if (prepared.unknownVariables.length) {
      const allowed = CAMPAIGN_VARIABLES.map((v) => `{{${v}}}`).join(", ");
      return {
        error: `Unknown variables: ${prepared.unknownVariables.join(", ")}. Campaigns can use ${allowed}.`,
        status: 422,
      };
    }
    ({ html, text, removed, lint } = prepared);
  } else if (!input.body && !input.providerTemplateId) {
    return { error: "Content needs a body or a provider template id", status: 400 };
  }

  const c = s.campaignContent;
  const values = {
    subject: input.subject,
    body: input.body ?? null,
    html,
    text,
    providerTemplateId: input.providerTemplateId ?? null,
    attachments: input.attachments ?? [],
  };
  const rows = await db
    .insert(c)
    .values({
      campaignId: row.id,
      channel: input.channel as typeof c.$inferInsert.channel,
      locale: input.locale as typeof c.$inferInsert.locale,
      ...values,
      revision: 1,
    })
    .onConflictDoUpdate({
      target: [c.campaignId, c.channel, c.locale],
      set: { ...values, revision: sql`${c.revision} + 1`, updatedAt: Date.now() },
      // Only the writer holding the current revision wins; a stale tab updates nothing.
      setWhere: eq(c.revision, input.revision ?? 0),
    })
    .returning({ revision: c.revision });
  if (rows.length === 0) return { error: "This content was changed in another tab — reload to continue", status: 409 };
  return { revision: rows[0]!.revision, removed, lint };
}

export async function updateCampaignAudience(
  db: Db,
  campaignPublicId: string,
  audience: AudienceDef,
): Promise<{ ok: true } | { error: string; status: number }> {
  // Same rule as content: once outbox rows exist for a send, the audience is
  // the record of who was actually mailed — changing it after the fact would
  // disagree with reality.
  const updated = await db
    .update(s.campaign)
    .set({ audience, updatedAt: Date.now() })
    .where(and(eq(s.campaign.id, campaignPublicId), inArray(s.campaign.status, ["draft", "scheduled"])))
    .returning({ id: s.campaign.id });
  if (updated.length > 0) return { ok: true };

  const [row] = await db
    .select({ id: s.campaign.id })
    .from(s.campaign)
    .where(eq(s.campaign.id, campaignPublicId))
    .limit(1);
  if (!row) return { error: "Campaign not found", status: 404 };
  return { error: "Audience can only be edited while a campaign is draft or scheduled", status: 409 };
}

export async function renameCampaign(
  db: Db,
  campaignPublicId: string,
  name: string,
): Promise<{ ok: true } | RouteError> {
  const trimmed = name.trim();
  if (!trimmed) return { error: "Name the campaign", status: 400 } as const;
  const rows = await db
    .update(s.campaign)
    .set({ name: trimmed, updatedAt: Date.now() })
    .where(and(eq(s.campaign.id, campaignPublicId), inArray(s.campaign.status, ["draft", "scheduled"])))
    .returning({ id: s.campaign.id });
  return rows.length
    ? ({ ok: true } as const)
    : ({ error: "Only a draft or scheduled campaign can be renamed", status: 409 } as const);
}

export async function setCampaignBrand(
  db: Db,
  campaignPublicId: string,
  brand: string | null,
): Promise<{ ok: true } | RouteError> {
  const rows = await db
    .update(s.campaign)
    .set({ brand, updatedAt: Date.now() })
    .where(and(eq(s.campaign.id, campaignPublicId), inArray(s.campaign.status, ["draft", "scheduled"])))
    .returning({ id: s.campaign.id });
  return rows.length
    ? ({ ok: true } as const)
    : ({ error: "Only a draft or scheduled campaign can change its sender", status: 409 } as const);
}

export interface CampaignReview {
  name: string;
  status: string;
  channels: string[];
  scheduledAt: number | null;
  content: { channel: string; locale: string; subject: string; html: string | null; body: string | null }[];
  breakdown: AudienceBreakdown;
  blocking: ChecklistItem[];
  warnings: ChecklistItem[];
}

/** Everything the Review step shows and the send/schedule routes enforce. */
export async function reviewCampaign(
  db: Db,
  deps: CampaignRouteDeps,
  campaignPublicId: string,
  opts: { footerConfigured: boolean },
): Promise<CampaignReview | null> {
  const [row] = await db
    .select({
      id: s.campaign.id,
      name: s.campaign.name,
      status: s.campaign.status,
      channels: s.campaign.channels,
      audience: s.campaign.audience,
      scheduledAt: s.campaign.scheduledAt,
    })
    .from(s.campaign)
    .where(eq(s.campaign.id, campaignPublicId))
    .limit(1);
  if (!row) return null;

  const content = await db
    .select({
      channel: s.campaignContent.channel,
      locale: s.campaignContent.locale,
      subject: s.campaignContent.subject,
      html: s.campaignContent.html,
      body: s.campaignContent.body,
      providerTemplateId: s.campaignContent.providerTemplateId,
    })
    .from(s.campaignContent)
    .where(eq(s.campaignContent.campaignId, row.id));
  const { breakdown } = await resolveAudienceDetailed(db, deps, row.audience);

  const blocking: ChecklistItem[] = [];
  const warnings: ChecklistItem[] = [];
  const channels = row.channels as string[];
  for (const channel of channels) {
    const c = content.find((x) => x.channel === channel);
    const result = campaignChecklist({
      channel,
      subject: c?.subject ?? "",
      html: c?.html ?? null,
      body: c?.body ?? null,
      providerTemplateId: c?.providerTemplateId ?? null,
      footerConfigured: opts.footerConfigured,
      eligible: breakdown.eligible,
      known: CAMPAIGN_VARIABLES,
    });
    for (const item of result.blocking) if (!blocking.some((b) => b.code === item.code)) blocking.push(item);
    for (const item of result.warnings) if (!warnings.some((w) => w.code === item.code)) warnings.push(item);
  }
  return {
    name: row.name,
    status: row.status,
    channels,
    scheduledAt: row.scheduledAt ?? null,
    content: content.map((c) => ({
      channel: c.channel,
      locale: c.locale,
      subject: c.subject,
      html: c.html,
      body: c.body,
    })),
    breakdown,
    blocking,
    warnings,
  };
}

export async function scheduleCampaign(
  db: Db,
  deps: CampaignRouteDeps,
  campaignPublicId: string,
  scheduledAt: number | null,
  opts: { footerConfigured: boolean },
): Promise<{ status: "draft" | "scheduled"; scheduledAt: number | null } | RouteError> {
  const review = await reviewCampaign(db, deps, campaignPublicId, opts);
  if (!review) return { error: "Campaign not found", status: 404 } as const;
  const now = deps.now ?? Date.now();
  const decision = scheduleDecision({ status: review.status, scheduledAt, now });
  if ("error" in decision) return decision;
  if (decision.status === "scheduled" && review.blocking.length) {
    return { error: "Fix the blocking items before scheduling", status: 422, blocking: review.blocking } as const;
  }
  const rows = await db
    .update(s.campaign)
    .set({ status: decision.status, scheduledAt: decision.scheduledAt, updatedAt: now })
    .where(and(eq(s.campaign.id, campaignPublicId), inArray(s.campaign.status, ["draft", "scheduled"])))
    .returning({ id: s.campaign.id });
  if (!rows.length) return { error: "This campaign has already started sending", status: 409 } as const;
  return decision;
}

/** The one place a user-initiated send takes ownership: exactly one caller moves draft|scheduled → sending. */
export async function claimForSend(db: Db, campaignPublicId: string): Promise<string | null> {
  const rows = await db
    .update(s.campaign)
    .set({ status: "sending", updatedAt: Date.now() })
    .where(and(eq(s.campaign.id, campaignPublicId), inArray(s.campaign.status, ["draft", "scheduled"])))
    .returning({ id: s.campaign.id });
  return rows[0]?.id ?? null;
}

/**
 * The scheduler's send. Claims only a campaign that is still `scheduled` and
 * due, so one unscheduled a moment ago is left alone, and re-runs the checklist
 * because a scheduled campaign stays editable. A campaign that no longer
 * passes goes back to draft instead of being sent.
 */
export async function sendScheduledCampaign(
  db: Db,
  deps: CampaignRouteDeps,
  campaignPublicId: string,
  opts: { footerConfigured: boolean; now?: number },
): Promise<{ queued: number; blocked?: ChecklistItem[] }> {
  const now = opts.now ?? deps.now ?? Date.now();
  const byId = eq(s.campaign.id, campaignPublicId);
  const claimed = await db
    .update(s.campaign)
    .set({ status: "sending", updatedAt: now })
    .where(and(byId, eq(s.campaign.status, "scheduled"), lte(s.campaign.scheduledAt, now)))
    .returning({ id: s.campaign.id });
  if (!claimed.length) return { queued: 0 };

  const review = await reviewCampaign(db, { ...deps, now }, campaignPublicId, opts);
  if (!review || review.blocking.length) {
    await db
      .update(s.campaign)
      .set({ status: "draft", scheduledAt: null, updatedAt: now })
      .where(and(byId, eq(s.campaign.status, "sending")));
    return { queued: 0, blocked: review?.blocking ?? [] };
  }
  return materializeCampaign(
    db,
    { resolveSegment: deps.resolveSegment, now, mailingCountry: deps.mailingCountry },
    campaignPublicId,
  );
}

export async function sendCampaign(
  db: Db,
  deps: CampaignRouteDeps,
  campaignPublicId: string,
  confirmedCount: number,
  opts: { footerConfigured: boolean },
): Promise<{ queued: number; warning?: string } | RouteError> {
  const review = await reviewCampaign(db, deps, campaignPublicId, opts);
  if (!review) return { error: "Campaign not found", status: 404 };
  if (review.blocking.length) return { error: "Fix the blocking items before sending", status: 422, blocking: review.blocking };
  // Claim before materializing: a double click or a second tab loses here instead of queueing twice.
  if ((await claimForSend(db, campaignPublicId)) === null) {
    return { error: "This campaign is already sending", status: 409 };
  }
  const { queued } = await materializeCampaign(db, deps, campaignPublicId);
  // A send is irreversible. If the audience moved between the admin approving
  // a number and this call, say so rather than quietly mailing a different set.
  if (queued !== confirmedCount) {
    return { queued, warning: `Audience changed: approved ${confirmedCount}, queued ${queued}` };
  }
  return { queued };
}

export async function getAudienceCount(
  db: Db,
  deps: CampaignRouteDeps,
  audience: AudienceDef,
): Promise<{ count: number; breakdown: AudienceBreakdown }> {
  const { breakdown } = await resolveAudienceDetailed(db, deps, audience);
  return { count: breakdown.eligible, breakdown };
}

interface DuplicateCampaignInput {
  /** Defaults to "<original name> (copy)". */
  name?: string;
  /** Defaults to the original campaign's audience. Pass to duplicate onto a different list. */
  audience?: AudienceDef;
}

/**
 * Clone a campaign's name/channels/content into a new draft. Content is
 * copied, not referenced, so editing the copy never touches the original —
 * campaign_content rows are immutable once a campaign leaves draft.
 */
export async function duplicateCampaign(
  db: Db,
  campaignPublicId: string,
  input: DuplicateCampaignInput = {},
): Promise<{ publicId: string } | { error: string; status: number }> {
  const [source] = await db
    .select({
      id: s.campaign.id,
      name: s.campaign.name,
      channels: s.campaign.channels,
      audience: s.campaign.audience,
      brand: s.campaign.brand,
    })
    .from(s.campaign)
    .where(eq(s.campaign.id, campaignPublicId))
    .limit(1);
  if (!source) return { error: "Campaign not found", status: 404 };

  const content = await db
    .select({
      channel: s.campaignContent.channel,
      locale: s.campaignContent.locale,
      subject: s.campaignContent.subject,
      body: s.campaignContent.body,
      html: s.campaignContent.html,
      text: s.campaignContent.text,
      providerTemplateId: s.campaignContent.providerTemplateId,
      attachments: s.campaignContent.attachments,
    })
    .from(s.campaignContent)
    .where(eq(s.campaignContent.campaignId, source.id));

  const copyId = newCampaignId();
  const now = Date.now();
  const stmts: Stmt[] = [
    db.insert(s.campaign).values({
      id: copyId,
      name: input.name ?? `${source.name} (copy)`,
      channels: source.channels,
      audience: input.audience ?? source.audience,
      brand: source.brand ?? null,
      status: "draft",
      createdAt: now,
      updatedAt: now,
    }),
  ];

  if (content.length > 0) {
    const contentRows = content.map((c) => ({
      ...c,
      campaignId: copyId,
      createdAt: now,
      updatedAt: now,
    }));
    const perRow = db.insert(s.campaignContent).values(contentRows[0]!).toSQL().params.length;
    const batchRows = Math.max(1, Math.floor(90 / perRow));
    for (const slice of chunks(contentRows, batchRows)) {
      stmts.push(db.insert(s.campaignContent).values(slice));
    }
  }

  await commit(db, stmts, () => new Error("unreachable"));
  return { publicId: copyId };
}

/**
 * Delete a draft/scheduled campaign that never sent. Refused once a campaign
 * has queued outbox rows (sending/sent/paused/cancelled) — those are the send
 * record and a duplicate/retrigger, not a delete, is how you walk it back.
 */
export async function deleteCampaign(
  db: Db,
  campaignPublicId: string,
): Promise<{ ok: true } | { error: string; status: number }> {
  const [source] = await db
    .select({ id: s.campaign.id, status: s.campaign.status })
    .from(s.campaign)
    .where(eq(s.campaign.id, campaignPublicId))
    .limit(1);
  if (!source) return { error: "Campaign not found", status: 404 };
  if (source.status !== "draft" && source.status !== "scheduled") {
    return { error: "Only a draft or scheduled campaign can be deleted", status: 409 };
  }

  const NotDeletable = class extends Error {};
  try {
    await commit(
      db,
      [
        guard("exists (select 1 from campaign where id = ? and status in ('draft', 'scheduled'))", [source.id]),
        db.delete(s.campaignContent).where(eq(s.campaignContent.campaignId, source.id)),
        db.delete(s.campaign).where(eq(s.campaign.id, source.id)),
      ],
      () => new NotDeletable(),
    );
  } catch (e) {
    if (e instanceof NotDeletable) {
      const [stillThere] = await db
        .select({ id: s.campaign.id })
        .from(s.campaign)
        .where(eq(s.campaign.id, source.id))
        .limit(1);
      if (!stillThere) return { error: "Campaign not found", status: 404 };
      return { error: "Only a draft or scheduled campaign can be deleted", status: 409 };
    }
    throw e;
  }
  return { ok: true };
}

/**
 * Mark a "sent" (fully queued) campaign as "completed" — an admin's manual
 * call that its results are final, since nothing here watches outbox drain
 * progress to flip it automatically. Idempotent from "completed" itself;
 * refused from any other status so a paused/cancelled send can't be closed
 * out as if it finished.
 */
export async function completeCampaign(
  db: Db,
  campaignPublicId: string,
): Promise<{ ok: true } | { error: string; status: number }> {
  const [source] = await db
    .select({ id: s.campaign.id, status: s.campaign.status })
    .from(s.campaign)
    .where(eq(s.campaign.id, campaignPublicId))
    .limit(1);
  if (!source) return { error: "Campaign not found", status: 404 };
  if (source.status === "completed") return { ok: true };
  if (source.status !== "sent") {
    return { error: "Only a sent campaign can be marked completed", status: 409 };
  }

  const updated = await db
    .update(s.campaign)
    .set({ status: "completed", updatedAt: Date.now() })
    .where(and(eq(s.campaign.id, source.id), eq(s.campaign.status, "sent")))
    .returning({ id: s.campaign.id });
  if (!updated.length) {
    const [recheck] = await db
      .select({ status: s.campaign.status })
      .from(s.campaign)
      .where(eq(s.campaign.id, source.id))
      .limit(1);
    if (recheck?.status === "completed") return { ok: true };
    return { error: "Only a sent campaign can be marked completed", status: 409 };
  }
  return { ok: true };
}

interface RetriggerCampaignInput {
  /** Restrict the resend to these contact lists only; omit to reuse the whole original audience. */
  listIds?: string[];
}

/**
 * Resend a campaign that has already gone out. A sent campaign's outbox rows
 * are keyed by its own publicId (`cmp:<id>:<address>`), so re-materializing
 * the same campaign row is a no-op by design — a retrigger has to be a new
 * campaign (new dedupe namespace) that copies the original's content, not a
 * re-run of the original.
 */
export async function retriggerCampaign(
  db: Db,
  deps: CampaignRouteDeps,
  campaignPublicId: string,
  input: RetriggerCampaignInput = {},
): Promise<{ publicId: string; queued: number } | { error: string; status: number }> {
  const [source] = await db
    .select({ name: s.campaign.name, audience: s.campaign.audience })
    .from(s.campaign)
    .where(eq(s.campaign.id, campaignPublicId))
    .limit(1);
  if (!source) return { error: "Campaign not found", status: 404 };

  const audience: AudienceDef = input.listIds
    ? { ...source.audience, segment: undefined, listIds: input.listIds }
    : source.audience;

  const day = new Date(deps.now ?? Date.now()).toISOString().slice(0, 10);
  const copy = await duplicateCampaign(db, campaignPublicId, {
    name: `${source.name} (retrigger ${day})`,
    audience,
  });
  if ("error" in copy) return copy;

  const { queued } = await materializeCampaign(db, deps, copy.publicId);
  return { publicId: copy.publicId, queued };
}

/**
 * Put a campaign's failed sends back in the queue. Delivery sends each row once
 * and never retries on its own, so this is the only way a failed campaign
 * message goes out again — a person decides. Rows keep their dedupe keys, so a
 * recipient who already got the message is never mailed twice.
 */
export async function retryFailedCampaign(
  db: Db,
  campaignPublicId: string,
): Promise<{ requeued: number } | { error: string; status: number }> {
  const [campaign] = await db
    .select({ id: s.campaign.id })
    .from(s.campaign)
    .where(eq(s.campaign.id, campaignPublicId))
    .limit(1);
  if (!campaign) return { error: "Campaign not found", status: 404 };

  const o = s.notificationOutbox;
  const now = Date.now();
  const rows = await db
    .update(o)
    .set({ status: "pending", nextAttemptAt: now, updatedAt: now })
    .where(and(eq(o.campaignId, campaign.id), eq(o.status, "failed")))
    .returning({ id: o.id });
  return { requeued: rows.length };
}
