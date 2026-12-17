import { createServerFn } from "@tanstack/react-start";
import { cookies, headers } from "@/lib/web/headers";
import { customerShellData, reviewNudgeUrl } from "@/lib/wire/customer-shell.d1";
import { customerSession } from "./guarded";

/** Run before any child loader, so its redirect wins over a child's refusal. */
export const checkCustomerGate = createServerFn({ method: "GET" }).handler(async () => {
  const { session } = await customerSession();
  return { userId: session.user.id };
});

export const loadCustomerShell = createServerFn({ method: "GET" })
  .validator((raw: unknown) => String(raw))
  .handler(async ({ data: route }) => {
    const { user } = await customerSession();
    const [shell, reviewUrl] = await Promise.all([customerShellData(user, { host: (await headers()).get("host"), cookies: await cookies(), route }), reviewNudgeUrl()]);
    return { shell, reviewUrl };
  });
