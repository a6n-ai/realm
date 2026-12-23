import { createServerFn } from "@tanstack/react-start";
import { customerShellData } from "@/lib/customer/shell.page-data";
import { enforceWelcome } from "@/lib/customer/welcome-gate";
import { customerSession } from "./guarded";

type Visit = { pathname: string; search: string };
const visit = (raw: unknown): Visit => {
  const { pathname, search } = (raw ?? {}) as Partial<Visit>;
  if (typeof pathname !== "string" || pathname.length > 200 || typeof search !== "string" || search.length > 500) throw new Error("Bad request");
  return { pathname, search };
};

/** Runs before any child loader: loaders run in parallel, so this redirect would lose to a child's refusal. */
export const checkCustomerGate = createServerFn({ method: "GET" })
  .validator(visit)
  .handler(async ({ data }) => {
    await customerSession();
    await enforceWelcome(data);
    return null;
  });

export const loadCustomerShell = createServerFn({ method: "GET" }).handler(async () => {
  const { session, user } = await customerSession();
  return customerShellData(session.user.id, user.id);
});
