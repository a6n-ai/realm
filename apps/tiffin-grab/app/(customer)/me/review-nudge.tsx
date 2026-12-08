import { ReviewNudgeView } from "@/components/customer/review-nudge-view";
import { reviewNudgeUrl } from "@/lib/account/review-nudge-url";

export async function ReviewNudge() {
  return <ReviewNudgeView reviewUrl={await reviewNudgeUrl()} />;
}
