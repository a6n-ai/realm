import { ForbiddenError, NotFoundError } from "@foundry/commons";
import { makePublicId } from "@foundry/database";
import { and, asc, eq, isNull, or } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { Brand } from "@/lib/brand";
import { publicPagesCache } from "@/lib/landing/public-cache.shared";
import { evictPublicPagesD1 } from "@/lib/landing/public-cache.d1";
import { noVisibleOrgs, orgScope, sees, type Visible } from "@/lib/tenant/org-scope.d1";


const newFaqId = makePublicId("faq");
/** A shared (null org) FAQ shows on every client's site, so only staff who see every client may change it. */
const canEditFaq = (visible: Visible, orgId: string | null) => (orgId ? sees(visible, orgId) : visible === "all");
const rowToFaq = (r: { id: string; question: string; answer: string; sortOrder: number; active: boolean }): Faq =>
  ({ publicId: r.id, question: r.question, answer: r.answer, sortOrder: r.sortOrder, active: r.active });

/** Override, not union: an org with its own active rows sees only those; otherwise the brand's null-org rows. */
export async function listPublicFaqsD1(db: Db, orgId: string | null, site: Brand): Promise<Faq[]> {
  return publicPagesCache.getOrSet(`faqs:${orgId ?? "brand"}:${site}`, async () => {
    const live = (own: ReturnType<typeof eq> | ReturnType<typeof isNull>) =>
      db.select().from(s.publicFaqs).where(and(own, eq(s.publicFaqs.active, true), eq(s.publicFaqs.site, site))).orderBy(asc(s.publicFaqs.sortOrder));
    if (orgId) {
      const own = await live(eq(s.publicFaqs.organizationId, orgId));
      if (own.length) return own.map(rowToFaq);
    }
    return (await live(isNull(s.publicFaqs.organizationId))).map(rowToFaq);
  });
}

/** Retired rows included, org-scoped; brand-shared (null org) rows are always visible. */
export async function listAllFaqsD1(db: Db, visible: Visible, site: Brand): Promise<EditableFaq[]> {
  const scope = visible === "all" || noVisibleOrgs(visible) ? orgScope(s.publicFaqs.organizationId, visible) : or(isNull(s.publicFaqs.organizationId), orgScope(s.publicFaqs.organizationId, visible));
  const rows = await db.select().from(s.publicFaqs).where(and(eq(s.publicFaqs.site, site), scope)).orderBy(asc(s.publicFaqs.sortOrder));
  return rows.map((r) => ({ ...rowToFaq(r), canEdit: canEditFaq(visible, r.organizationId) }));
}

/** The caller has checked settings:write; `visible` decides which clients' FAQs that reaches. A create takes its scope and site from `values`; an edit keeps the row's own. */
export async function saveFaqD1(db: Db, visible: Visible, publicId: string | null, values: { question?: string; answer?: string; active?: boolean; organizationId?: string | null; site?: string }, actorId: string | null): Promise<Faq> {
  const now = Date.now();
  if (!publicId) {
    if (!canEditFaq(visible, values.organizationId ?? null)) throw new ForbiddenError("You can't add an FAQ for every client");
    const [row] = await db.insert(s.publicFaqs).values({ id: newFaqId(), question: values.question ?? "", answer: values.answer ?? "", active: values.active ?? true, organizationId: values.organizationId ?? null, site: values.site ?? "tiffingrab", createdAt: now, updatedAt: now, createdBy: actorId, updatedBy: actorId } as never).returning();
    await evictPublicPagesD1(db);
    return rowToFaq(row as never);
  }
  const { organizationId: _o, site: _s, ...edit } = values;
  const [row] = await db.update(s.publicFaqs).set({ ...edit, updatedAt: now, updatedBy: actorId } as never).where(and(eq(s.publicFaqs.id, publicId), orgScope(s.publicFaqs.organizationId, visible))).returning();
  if (!row) throw new NotFoundError("FAQ not found");
  await evictPublicPagesD1(db);
  return rowToFaq(row as never);
}

export async function retireFaqD1(db: Db, visible: Visible, publicId: string, actorId: string | null): Promise<Faq> {
  return saveFaqD1(db, visible, publicId, { active: false }, actorId);
}

export type Faq = { publicId: string; question: string; answer: string; sortOrder: number; active: boolean };
export type EditableFaq = Faq & { canEdit: boolean };
