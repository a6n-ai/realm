import { can } from "@/lib/auth/guards";
import { allowedNavHrefsWith } from "./nav-permissions.pure";

export const allowedNavHrefs = () => allowedNavHrefsWith(can);
