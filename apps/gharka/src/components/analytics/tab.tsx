import { PageLoading } from "@foundry/navigation/page-loading";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { type ErrorComponentProps, useRouter } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { errorText } from "../../lib/error-copy";

/** Loading, error and layout shared by every analytics tab route. */
export const tabStates = {
  pendingComponent: () => <PageLoading layout="cards" stats={4} rows={3} />,
  errorComponent: ({ error }: ErrorComponentProps) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
};

export function Tab({ denied, children }: { denied?: boolean; children?: ReactNode }) {
  return denied ? <DeniedState /> : <div className="flex min-w-0 flex-col gap-6">{children}</div>;
}

/** Two cards side by side on a wide screen. */
export const Pair = ({ children }: { children: ReactNode }) => <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-2">{children}</div>;
