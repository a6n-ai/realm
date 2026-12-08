import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { depsFor } from "../deps";
import { read, refusing, WRITE } from "../guarded.fns";
import { validate } from "../schemas";
import { adjustWalletSchema, payFromWalletSchema, walletCustomerSchema, walletListSchema } from "./schemas";
import { createWalletService } from "./service";

const svc = (org: string) => createWalletService(depsFor(env).db, org);

export const walletsFn = createServerFn({ method: "GET" })
  .validator(validate(walletListSchema))
  .handler(({ data }) =>
    read("wallet:read", async (actor) => ({ ...(await svc(actor.organizationId).list(data)), page: data.page, canAdjust: actor.permissions.includes("wallet:adjust") })),
  );

export const customerWalletFn = createServerFn({ method: "GET" })
  .validator(validate(walletCustomerSchema))
  .handler(({ data }) =>
    read("wallet:read", async (actor) => ({ wallet: await svc(actor.organizationId).forCustomer(data.customerId), canAdjust: actor.permissions.includes("wallet:adjust") })),
  );

export const adjustWalletFn = createServerFn({ method: "POST" })
  .validator(validate(adjustWalletSchema))
  .handler(({ data }) => refusing(WRITE("wallet:adjust"), (actor) => svc(actor.organizationId).adjust(data, actor)));

// Spending credit on an order is taking a payment, so it needs payment:create rather than wallet:adjust.
export const payFromWalletFn = createServerFn({ method: "POST" })
  .validator(validate(payFromWalletSchema))
  .handler(({ data }) => refusing(WRITE("payment:create"), (actor) => svc(actor.organizationId).pay(data.orderId, data.amountAed, actor)));
