import { createServerFn } from "@tanstack/react-start";
import { staffSession } from "./guarded";

/** Run before any child loader: loaders run in parallel, so the layout's redirect would lose to a child's refusal. */
export const checkStaffGate = createServerFn({ method: "GET" }).handler(async () => {
  const { session } = await staffSession();
  return { userId: session.user.id };
});
