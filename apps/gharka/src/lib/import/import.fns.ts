// TEMPORARY, see ./service.ts.
import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { depsFor } from "../deps";
import { refusing, WRITE } from "../guarded.fns";
import { importWorkbook } from "./service";

const MAX_BYTES = 5_000_000;

export const importWorkbookFn = createServerFn({ method: "POST" })
  .validator((data: FormData) => data)
  .handler(({ data }) =>
    refusing(WRITE("kitchen:update"), async (actor) => {
      const file = data instanceof FormData ? data.get("file") : null;
      if (!(file instanceof File) || file.size > MAX_BYTES) return { ok: false, code: "bad_workbook", reason: "Choose the .xlsx workbook, under 5 MB." } as const;
      return importWorkbook(depsFor(env).db, actor, new Uint8Array(await file.arrayBuffer()));
    }),
  );
