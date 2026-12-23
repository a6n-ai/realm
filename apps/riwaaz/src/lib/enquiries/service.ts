import { desc } from "drizzle-orm";
import type { Db } from "../../db/client";
import { enquiries } from "../../db/schema";
import type { EnquiryInput } from "./schemas";

export async function createEnquiry(db: Db, input: EnquiryInput) {
  const id = `enq_${crypto.randomUUID()}`;
  await db.insert(enquiries).values({ id, name: input.name, contact: input.contact, occasion: input.occasion, createdAt: new Date() });
  return id;
}

export const listEnquiries = (db: Db) => db.select().from(enquiries).orderBy(desc(enquiries.createdAt)).limit(200);
