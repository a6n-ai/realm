import { noVisibleOrgs, orgScope, type Visible } from "@/lib/tenant/org-scope";
import { and, asc, eq, isNull, or } from "drizzle-orm";
import { UpdatableRepository } from "@foundry/database";
import { db } from "@/db/client";
import { publicFaqs } from "@/db/schema";
import { SessionUpdatableService } from "@/lib/services/session-service";
import type { Brand } from "@/lib/brand";
import { evictPublicPages, publicPagesCache } from "@/lib/landing/public-cache";

export type Faq = { publicId: string; question: string; answer: string; sortOrder: number; active: boolean };

type FaqRow = { publicId?: string; question: string; answer: string; sortOrder: number; active: boolean };

function rowToFaq(row: FaqRow): Faq {
  return { publicId: row.publicId ?? "", question: row.question, answer: row.answer, sortOrder: row.sortOrder, active: row.active };
}

class FaqService extends SessionUpdatableService<typeof publicFaqs> {}
const faqService = new FaqService(new UpdatableRepository(db, publicFaqs, publicFaqs.publicId, publicFaqs.id));

/** Override, not union: an org with its own active rows sees only those; otherwise the brand's null-org rows. */
export async function listPublicFaqs(orgId: string | null, site: Brand): Promise<Faq[]> {
  return publicPagesCache.getOrSet(`faqs:${orgId ?? "brand"}:${site}`, () => loadPublicFaqs(orgId, site));
}

async function loadPublicFaqs(orgId: string | null, site: Brand): Promise<Faq[]> {
  if (orgId) {
    const ownRows = await db
      .select()
      .from(publicFaqs)
      .where(and(eq(publicFaqs.organizationId, orgId), eq(publicFaqs.active, true), eq(publicFaqs.site, site)))
      .orderBy(asc(publicFaqs.sortOrder));
    if (ownRows.length) return ownRows.map(rowToFaq);
  }

  const brandRows = await db
    .select()
    .from(publicFaqs)
    .where(and(isNull(publicFaqs.organizationId), eq(publicFaqs.active, true), eq(publicFaqs.site, site)))
    .orderBy(asc(publicFaqs.sortOrder));
  return brandRows.map(rowToFaq);
}

/** Retired rows included, org-scoped like listOrdersPage; brand-shared (null org) rows are always visible. */
export async function listAllFaqs(visible: Visible, site: Brand): Promise<Faq[]> {
  const rows = await db
    .select()
    .from(publicFaqs)
    .where(and(eq(publicFaqs.site, site), visible === "all" || noVisibleOrgs(visible) ? orgScope(publicFaqs.organizationId, visible) : or(isNull(publicFaqs.organizationId), orgScope(publicFaqs.organizationId, visible))))
    .orderBy(asc(publicFaqs.sortOrder));
  return rows.map(rowToFaq);
}

export async function saveFaq(publicId: string | null, values: Record<string, unknown>): Promise<Faq> {
  const row = publicId ? await faqService.update(publicId, values) : await faqService.create(values);
  await evictPublicPages();
  return rowToFaq(row as unknown as FaqRow);
}

export async function retireFaq(publicId: string): Promise<Faq> {
  const row = await faqService.update(publicId, { active: false });
  await evictPublicPages();
  return rowToFaq(row as unknown as FaqRow);
}
