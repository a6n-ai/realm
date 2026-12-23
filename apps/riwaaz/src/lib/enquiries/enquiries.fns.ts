import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import { env } from "cloudflare:workers";
import { getDb } from "../../db/client";
import { requireStaff } from "../auth";
import { validate } from "../schemas";
import { enquiryInput } from "./schemas";
import { createEnquiry, listEnquiries } from "./service";

export const submitEnquiryFn = createServerFn({ method: "POST" })
  .validator(validate(enquiryInput))
  .handler(async ({ data }) => {
    // A bot gets the same answer as a visitor and nothing is stored.
    if (data.website) return { ok: true };
    await createEnquiry(getDb(env), data);
    return { ok: true };
  });

export const listEnquiriesFn = createServerFn({ method: "GET" }).handler(async () => {
  await requireStaff(env, getRequestHeaders());
  return listEnquiries(getDb(env));
});
