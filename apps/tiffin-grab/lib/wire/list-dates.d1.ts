import { db } from "@/db/d1/client";
import { withDefaultMonthD1, withExplicitDatesD1, withListDatesD1 } from "@/lib/list/default-month.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
/** The list date helpers with the same names and arguments as the Postgres ones: the business timezone comes from the app settings. */
const zone = async () => (await getAppSettingsD1(db)).timezone;
export const withDefaultMonth = async <T extends Parameters<typeof withDefaultMonthD1>[0]>(sp: T): Promise<T> => withDefaultMonthD1(sp, await zone());
export const withExplicitDates = async <T extends Parameters<typeof withExplicitDatesD1>[0]>(sp: T): Promise<T> => withExplicitDatesD1(sp, await zone());
export const withListDates = async <T extends Parameters<typeof withListDatesD1>[0]>(sp: T): Promise<T> => withListDatesD1(sp, await zone());
export { epochBoundsWhere, epochBoundsWhereSql, epochRange } from "@/lib/list/default-month.pure";
