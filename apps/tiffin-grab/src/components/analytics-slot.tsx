import { Suspense, type ReactNode } from "react";
import { Await } from "@tanstack/react-router";
import { NoAccessNote } from "@/components/auth/no-access-note";
import { ClientUnavailable } from "@/components/dashboard/analytics/client-alert";

export function slot<T>(promise: Promise<T>, fallback: ReactNode, view: (value: T) => ReactNode) {
  return (
    <Suspense fallback={fallback}>
      <Await promise={promise}>{view}</Await>
    </Suspense>
  );
}

export function TabBlocked({ tab }: { tab: { state: "denied" } | { state: "unavailable"; href: string } }) {
  return tab.state === "unavailable" ? <ClientUnavailable href={tab.href} /> : <NoAccessNote />;
}
