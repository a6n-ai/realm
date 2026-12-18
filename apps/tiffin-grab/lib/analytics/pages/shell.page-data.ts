import { db } from "@/db/d1/client";
import { analyticsPagesD1 } from "./analytics.page-data.d1";

// Built per call: the D1 handle is read from the request, never at module load.
const shell = () => analyticsPagesD1(db).shell;

export const analyticsScopeData: ReturnType<typeof shell>["analyticsScopeData"] = (...a) => shell().analyticsScopeData(...a);
export const analyticsAccess: ReturnType<typeof shell>["analyticsAccess"] = (...a) => shell().analyticsAccess(...a);
export const analyticsFilterData: ReturnType<typeof shell>["analyticsFilterData"] = (...a) => shell().analyticsFilterData(...a);
export const analyticsShellData: ReturnType<typeof shell>["analyticsShellData"] = (...a) => shell().analyticsShellData(...a);
export const analyticsTabScope: ReturnType<typeof shell>["analyticsTabScope"] = (...a) => shell().analyticsTabScope(...a);
