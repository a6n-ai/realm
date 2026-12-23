import { db } from "@/db/d1/client";
import { customerShellDataD1 } from "@/lib/account/customer-shell.page-data.d1";
import { reviewNudgeUrlD1 } from "@/lib/account/review-nudge-url.d1";
import { resolveRequestOrg } from "@/lib/tenant/resolve-request-org";

type Args = Parameters<typeof customerShellDataD1>;

export const customerShellData = async (user: Args[1], req: Args[2]) => customerShellDataD1(db, user, req, await resolveRequestOrg());
export const reviewNudgeUrl = () => reviewNudgeUrlD1(db);
