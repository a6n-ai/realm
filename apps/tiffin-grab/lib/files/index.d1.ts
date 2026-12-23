// The names callers import from @/lib/files, bound to D1, so the flip is an import-path change. Each call builds its store from the global
// db, which resolves per request (never at module scope).
import { db } from "@/db/d1/client";
import { isSecuredD1, makeStorage, securedFilesD1, staticFilesD1 } from "./files.d1";

export { makeStorage };
export const filesService = () => staticFilesD1(db);
export const securedFilesService = () => securedFilesD1(db);
export const isSecured = (path: string) => isSecuredD1(db, path);
