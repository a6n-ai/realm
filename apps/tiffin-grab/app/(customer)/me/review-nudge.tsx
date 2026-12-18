import { ReviewNudgeView } from "@/components/customer/review-nudge-view";
import { reviewNudgeUrl } from "@/lib/wire/customer-shell.d1";

export async function ReviewNudge() {
  return <ReviewNudgeView reviewUrl={await reviewNudgeUrl()} />;
}
