import { db } from "@/db/d1/client";
import { can } from "@/lib/auth/guards.d1";
import { requireStaffOrg } from "@/lib/auth/org-access.d1";
import { getSession } from "@/lib/auth/session.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { inquiryDetailData as inquiryDetailD1 } from "@/lib/inquiries/inquiry-detail.page-data.d1";
import { inquiriesPageData as inquiriesPageD1, inquiryImportSources as inquiryImportSourcesD1, type InquiriesListActor } from "@/lib/inquiries/inquiries-list.page-data.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
/** Inquiry page-data with the same names and arguments as the Postgres page-data files, bound to the signed-in staff member and the Worker's D1 database. */
const ownClient = () => requireStaffOrg().catch(() => null);
async function listActor(): Promise<InquiriesListActor> {
  const session = await getSession();
  const [visible, client, canRenewals, canExport, canReassign, wallet, finance] = await Promise.all([
    resolveSessionVisibleOrgIds(session),
    ownClient(),
    can({ order: ["read"] }),
    can({ inquiry: ["export"] }),
    can({ member: ["update"] }),
    can({ wallet: ["read"] }),
    can({ finance: ["read"] }),
  ]);
  return { viewerId: session?.user.id ?? null, visible, ownClient: client, canRenewals, canExport, canReassign: Boolean(session?.user) && canReassign, wallet, finance };
}
export const inquiriesPageData = async (search: Record<string, string | undefined>) => inquiriesPageD1(db, await listActor(), search, await getAppSettingsD1(db));
export const inquiryImportSources = () => inquiryImportSourcesD1(db);
export const inquiryDetailData = async (id: string) => {
  const session = await getSession();
  const [visible, client, canReassign, canOrder, settings] = await Promise.all([
    resolveSessionVisibleOrgIds(session),
    ownClient(),
    can({ member: ["update"] }),
    can({ order: ["read"] }),
    getAppSettingsD1(db),
  ]);
  return inquiryDetailD1(db, { id: session?.user.id ?? null, visible, canReassign: Boolean(session?.user) && canReassign, canOrder, ownClient: client }, id, settings);
};
