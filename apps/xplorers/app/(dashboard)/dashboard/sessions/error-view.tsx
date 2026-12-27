import { LoadFailed } from "@foundry/ui/load-failed";

export function ErrorView({ reset }: { reset: () => void }) {
  return <LoadFailed message="Could not load sessions." onRetry={reset} />;
}
