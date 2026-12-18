import { parseFilterState } from "@/components/ds";
import { inquiryBucketWhere, type QueueTab } from "@/lib/inquiries/inquiries.service.d1";
import { inquirySpec } from "@/lib/inquiries/inquiry-facets";
import { withListDates } from "@/lib/wire/list-dates.d1";
import { parseInquiryBucket } from "@/lib/list/inquiries-drill";
import { resolveOwnerParam } from "@/lib/list/presets";

const QUEUES: QueueTab[] = ["due", "overdue", "upcoming", "open", "closed", "quick"];

/** The Leads list's URL as a query: the page and the export read it the same way. */
export async function inquiryListQuery(raw: Record<string, string | undefined>, viewer: string | undefined, spec = inquirySpec({ owners: [], sources: [], subsources: [], zones: [] })) {
  const sp = await withListDates(raw);
  const bucket = parseInquiryBucket(sp.bucket);
  const queue = QUEUES.find((q) => q === sp.queue) ?? "due";
  const { condition, page } = parseFilterState(spec, { ...sp, owner: resolveOwnerParam(sp.owner, viewer) });
  // A KPI drill-down replaces the queue tab: the card counted every matching inquiry.
  return { sp, bucket, queue, condition, page, bucketWhere: bucket ? inquiryBucketWhere(bucket) : undefined };
}
