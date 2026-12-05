import { createServerFn } from "@tanstack/react-start";
import type { RoleValue } from "@foundry/commons";
import { accountPageData } from "@/lib/account/account.page-data";
import { referPageData } from "@/lib/account/refer.page-data";
import { customerSession } from "./guarded";

// Every read below is scoped by the session user. Nothing in the input names a customer.

export const loadAccountPage = createServerFn({ method: "GET" })
  .validator((search: { section?: unknown }) => ({ section: typeof search.section === "string" ? search.section : undefined }))
  .handler(async ({ data }) => {
    const { session, user } = await customerSession();
    return accountPageData(user, session.user.role as RoleValue, data.section);
  });

export const loadReferPage = createServerFn({ method: "GET" }).handler(async () => {
  const { user } = await customerSession();
  return referPageData(user.id);
});
