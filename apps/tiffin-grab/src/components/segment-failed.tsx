import { useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { isForbiddenError } from "../shims/next-navigation";

type NextError = (props: { error: Error; reset: () => void }) => ReactElement;

/** A segment's Next error.tsx as a route errorComponent. A refusal is passed up to the root, which draws the no-access page, as Next does. */
// Return types spelled out: inferring them through useRouter() would loop back into the route tree.
export function segmentFailed(Screen: NextError): (props: ErrorComponentProps) => ReactElement {
  function Retry({ error }: { error: Error }): ReactElement {
    const router = useRouter();
    return <Screen error={error} reset={() => void router.invalidate()} />;
  }
  return function SegmentFailed({ error }: ErrorComponentProps): ReactElement {
    if (isForbiddenError(error)) throw error;
    return <Retry error={error as Error} />;
  };
}
