import { db } from "@/db/d1/client";
import { hasGoogleLinked as hasGoogleLinkedD1 } from "@/lib/auth/google-link.d1";

export const hasGoogleLinked = (userId: string) => hasGoogleLinkedD1(db, userId);
