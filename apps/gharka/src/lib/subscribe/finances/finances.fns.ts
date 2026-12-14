import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import { env } from "cloudflare:workers";
import { checkCustomerOrigin } from "../../auth/actor";
import { open } from "../../guarded.fns";
import { currentCustomer } from "../current";
import { myFinances } from "./service";

export const myFinancesFn = createServerFn({ method: "POST" }).handler(() =>
  open(async () => {
    checkCustomerOrigin(env, getRequestHeaders());
    const me = await currentCustomer(env, getRequestHeaders());
    return me?.link.ok ? myFinances(me.db, me.org, me.link.customerId) : null;
  }),
);
