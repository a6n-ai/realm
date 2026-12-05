import { Suspense, type ReactNode } from "react";
import { Await } from "@tanstack/react-router";
import { NoAccessNote } from "@/components/auth/no-access-note";
import { FranchiseUnavailable } from "@/components/dashboard/analytics/franchise-alert";

/** A section of an analytics tab: its skeleton until the streamed value arrives. */
export function slot<T>(promise: Promise<T>, fallback: ReactNode, view: (value: T) => ReactNode) {
  return (
    <Suspense fallback={fallback}>
      <Await promise={promise}>{view}</Await>
    </Suspense>
  );
}

export function TabBlocked({ tab }: { tab: { state: "denied" } | { state: "unavailable"; href: string } }) {
  return tab.state === "unavailable" ? <FranchiseUnavailable href={tab.href} /> : <NoAccessNote />;
}
