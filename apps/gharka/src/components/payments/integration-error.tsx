import { ErrorState } from "@foundry/ui/admin/error-state";
import { type ErrorComponentProps, useRouter } from "@tanstack/react-router";
import { errorText } from "../../lib/error-copy";

export function IntegrationError({ error }: ErrorComponentProps) {
  const router = useRouter();
  return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
}
