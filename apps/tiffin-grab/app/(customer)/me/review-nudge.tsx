import { ReviewNudgeView } from "@/components/customer/review-nudge-view";
import { reviewNudgeUrl } from "@/lib/account/review-nudge-url";

/** Server component: decides whether to render, never itself a client component. */
export async function ReviewNudge() {
  return <ReviewNudgeView reviewUrl={await reviewNudgeUrl()} />;
}
