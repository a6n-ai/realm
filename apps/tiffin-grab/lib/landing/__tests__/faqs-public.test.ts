import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, like } from "drizzle-orm";

const { db } = await import("@/db/client");
const { organization, publicFaqs } = await import("@/db/schema");
const { listPublicFaqs, listAllFaqs } = await import("../faqs.service");
const { evictPublicPages } = await import("@/lib/landing/public-cache");

const PFX = "zz-faq-";
let orgWithFaqs: string;
let orgWithout: string;

async function makeOrg(slug: string, code: string): Promise<string> {
  await db.insert(organization).values({ name: slug, slug, clientCode: code }).onConflictDoNothing();
  return (await db.select({ id: organization.id }).from(organization).where(eq(organization.slug, slug)).limit(1))[0]!.id;
}

describe("listPublicFaqs", () => {
  beforeAll(async () => {
    orgWithFaqs = await makeOrg(`${PFX}own`, "ZZFAQ1");
    orgWithout = await makeOrg(`${PFX}none`, "ZZFAQ2");
    await db.delete(publicFaqs).where(like(publicFaqs.question, `${PFX}%`));
    await db.insert(publicFaqs).values([
      { question: `${PFX}org`, answer: "a", organizationId: orgWithFaqs },
      { question: `${PFX}brand`, answer: "a", organizationId: null },
      { question: `${PFX}health`, answer: "a", organizationId: null, site: "healthgrab" },
    ]);
    await evictPublicPages();
  });
  afterAll(async () => {
    await db.delete(publicFaqs).where(like(publicFaqs.question, `${PFX}%`));
    await evictPublicPages();
  });

  it("returns the org's FAQs for an org id and brand FAQs for null", async () => {
    const own = (await listPublicFaqs(orgWithFaqs, "tiffingrab")).map((f) => f.question);
    expect(own).toEqual([`${PFX}org`]);
    const fallback = (await listPublicFaqs(orgWithout, "tiffingrab")).map((f) => f.question);
    expect(fallback).toContain(`${PFX}brand`);
    expect(fallback).not.toContain(`${PFX}org`);
    const brand = (await listPublicFaqs(null, "tiffingrab")).map((f) => f.question);
    expect(brand).toContain(`${PFX}brand`);
    expect(brand).not.toContain(`${PFX}org`);
  });

  it("returns only the requested site's rows", async () => {
    const health = (await listPublicFaqs(null, "healthgrab")).map((f) => f.question);
    expect(health).toEqual([`${PFX}health`]);
    expect((await listPublicFaqs(null, "tiffingrab")).map((f) => f.question)).not.toContain(`${PFX}health`);
    const all = (await listAllFaqs("all", "healthgrab")).map((f) => f.question);
    expect(all).toContain(`${PFX}health`);
    expect(all).not.toContain(`${PFX}brand`);
  });
});
