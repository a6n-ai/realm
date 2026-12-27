import { z } from "zod";

const text = z.string().max(120).optional().catch(undefined);

/** Everything the analytics URL may carry. A bad value is dropped, never an error. */
export const analyticsSearchSchema = z.object({
  from: text,
  to: text,
  range: text,
  plan: text,
  size: text,
  area: text,
  method: text,
  category: text,
  subcategory: text,
  status: text,
  priority: text,
});
export type AnalyticsSearch = z.infer<typeof analyticsSearchSchema>;
