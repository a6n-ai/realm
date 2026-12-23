import { can } from "@/lib/auth/guards.d1";
import { allowedNavHrefsWith } from "./nav-permissions.pure";

export const allowedNavHrefs = () => allowedNavHrefsWith(can);
