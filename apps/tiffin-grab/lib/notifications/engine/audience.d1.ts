import { normalizeAddress } from "@foundry/commons";
import type { AudienceBreakdown, AudienceDef } from "@relay/engine";
import { and, inArray, isNotNull, isNull, sql, type AnyColumn } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { classifyAudience, dedupeRecipients, hasOrderRule, isConsentValid, type Recipient } from "./audience.pure";

export { classifyAudience, dedupeRecipients, isConsentValid, type AudienceBreakdown, type Recipient };

const inIds = (col: AnyColumn, ids: string[]) =>
  ids.length <= 90 ? inArray(col, ids) : sql`${col} in (select value from json_each(${JSON.stringify(ids)}))`;

export interface AudienceDeps {
  /**
   * App-specific segment query. The engine cannot know what an "order" is, so
   * each app supplies a resolver that turns a segment definition into user ids.
   */
  resolveSegment: (segment: NonNullable<AudienceDef["segment"]>) => Promise<string[]>;
  now?: number;
  /** ISO country for marketing rules. Defaults to CA (CASL). */
  mailingCountry?: string;
}

/**
 * Resolve an audience definition into deliverable recipients.
 *
 * Exclusions applied here, in order: lapsed implied consent, unsubscribed list
 * members, and any address suppressed for marketing. The suppression check runs
 * LAST and over the final address set, so a recipient reached through both a
 * segment and a list cannot slip past it on one path.
 */
export async function resolveAudienceDetailed(
  db: Db,
  deps: AudienceDeps,
  def: AudienceDef,
): Promise<{ recipients: Recipient[]; breakdown: AudienceBreakdown }> {
  const now = deps.now ?? Date.now();
  const mailingCountry = deps.mailingCountry ?? "CA";
  const out: Recipient[] = [];
  let lapsedListMembers = 0;
  let unsubscribedListMembers = 0;

  if (def.segment && hasOrderRule(def.segment)) {
    const ids = [...new Set(await deps.resolveSegment(def.segment))];
    if (ids.length > 0) {
      const rows = await db
        .select({
          id: s.users.id,
          email: s.users.email,
          phone: s.users.phone,
          name: s.users.name,
        })
        .from(s.users)
        .where(inIds(s.users.id, ids));
      for (const r of rows) {
        out.push({
          userId: r.id,
          email: r.email ?? undefined,
          phone: r.phone ?? undefined,
          name: r.name ?? undefined,
        });
      }
    }
  }

  if (def.listIds?.length) {
    const listIds = [...new Set(def.listIds)];
    const lists = await db
      .select({
        id: s.contactList.id,
        source: s.contactList.consentSource,
        consentAt: s.contactList.consentAt,
      })
      .from(s.contactList)
      .where(inIds(s.contactList.id, listIds));

    // A list whose implied consent has lapsed contributes nobody. Filtering the
    // whole list is correct: consent_at is a property of how the list was
    // gathered, not of an individual row.
    const live = lists.filter((l) =>
      isConsentValid(l.source, Number(l.consentAt), now, mailingCountry),
    );

    const lapsedIds = lists.filter((l) => !live.includes(l)).map((l) => l.id);
    if (lapsedIds.length > 0) {
      const [row] = await db
        .select({ count: sql<number>`cast(count(*) as integer)` })
        .from(s.contactListMember)
        .where(inIds(s.contactListMember.listId, lapsedIds));
      lapsedListMembers = Number(row?.count ?? 0);
    }

    if (live.length > 0) {
      const liveIds = live.map((l) => l.id);
      const [unsubRow] = await db
        .select({ count: sql<number>`cast(count(*) as integer)` })
        .from(s.contactListMember)
        .where(and(inIds(s.contactListMember.listId, liveIds), isNotNull(s.contactListMember.unsubscribedAt)));
      unsubscribedListMembers = Number(unsubRow?.count ?? 0);

      const members = await db
        .select({
          email: s.contactListMember.email,
          phone: s.contactListMember.phone,
          name: s.contactListMember.name,
          vars: s.contactListMember.vars,
        })
        .from(s.contactListMember)
        .where(and(inIds(s.contactListMember.listId, liveIds), isNull(s.contactListMember.unsubscribedAt)));
      for (const m of members) {
        out.push({
          email: m.email ?? undefined,
          phone: m.phone ?? undefined,
          name: m.name ?? undefined,
          vars: m.vars ?? {},
        });
      }
    }
  }

  const addresses = [...new Set(out.flatMap((r) => [r.email, r.phone].filter(Boolean) as string[]).map(normalizeAddress))];
  const suppressions =
    addresses.length === 0
      ? []
      : await db
          .select({ address: s.messageSuppression.address, reason: s.messageSuppression.reason })
          .from(s.messageSuppression)
          .where(
            and(
              inIds(s.messageSuppression.address, addresses),
              inArray(s.messageSuppression.scope, ["all", "marketing"]),
            ),
          );

  return classifyAudience({
    candidates: out,
    lapsedListMembers,
    unsubscribedListMembers,
    suppressions,
  });
}

export async function resolveAudience(db: Db, deps: AudienceDeps, def: AudienceDef): Promise<Recipient[]> {
  return (await resolveAudienceDetailed(db, deps, def)).recipients;
}

export async function countAudience(db: Db, deps: AudienceDeps, def: AudienceDef): Promise<number> {
  return (await resolveAudienceDetailed(db, deps, def)).breakdown.eligible;
}
