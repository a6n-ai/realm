import type { Db } from "@/db/d1/client";
import { resolveSegment } from "@/lib/campaigns/segment.d1";

export const campaignDepsD1 = (db: Db) => ({ resolveSegment: (segment: Parameters<typeof resolveSegment>[1]) => resolveSegment(db, segment) });
