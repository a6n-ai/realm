import { markReviewNudgeDone } from "@/app/(customer)/me/review-nudge-actions";
import { ReviewBanner } from "@/components/customer/review-banner";

export function ReviewNudgeView({ reviewUrl }: { reviewUrl: string | null }) {
  return reviewUrl ? <ReviewBanner reviewUrl={reviewUrl} onDone={markReviewNudgeDone} /> : null;
}
