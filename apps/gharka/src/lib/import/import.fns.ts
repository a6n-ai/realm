import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { depsFor } from "../deps";
import { readAny, refusing, WRITE } from "../guarded.fns";
import { importFromForm, importPreview } from "./service";

// Both are for owners only; the service checks the role.
export const importPreviewFn = createServerFn({ method: "GET" }).handler(() => readAny((actor) => importPreview(depsFor(env).db, actor)));

export const importWorkbookFn = createServerFn({ method: "POST" })
  .validator((data: FormData) => data)
  .handler(({ data }) => refusing(WRITE("kitchen:update"), (actor) => importFromForm(depsFor(env).db, actor, data)));
