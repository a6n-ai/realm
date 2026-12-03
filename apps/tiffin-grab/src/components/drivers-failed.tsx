import { useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import type { ReactElement } from "react";
import DriversError from "@/app/(dashboard)/dashboard/dispatch/drivers/error";
import { isForbiddenError } from "../shims/next-navigation";

/** The drivers tab's error.tsx. A refusal is passed up to the root, which draws the no-access page, as Next does. */
// Return types spelled out: inferring them through useRouter() would loop back into the route tree.
export function DriversFailed({ error }: ErrorComponentProps): ReactElement {
  if (isForbiddenError(error)) throw error;
  return <Retry error={error as Error} />;
}

function Retry({ error }: { error: Error }): ReactElement {
  const router = useRouter();
  return <DriversError error={error} reset={() => void router.invalidate()} />;
}
