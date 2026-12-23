import { createServerFn } from "@tanstack/react-start";
import { customerPageData, customersPageData } from "@/lib/customers/customers.page-data";
import { listSearch } from "@/lib/list-search";
import { guard } from "./guarded";

const customersSearch = listSearch("status");

export const loadCustomers = createServerFn({ method: "GET" })
  .validator(customersSearch)
  .handler(async ({ data }) => {
    await guard({ user: ["list"] });
    return customersPageData(data);
  });

export const loadCustomer = createServerFn({ method: "GET" })
  .validator((id: unknown) => {
    if (typeof id !== "string" || id.length > 64) throw new Error("Bad request");
    return id;
  })
  .handler(async ({ data }) => {
    await guard({ user: ["list"] });
    return customerPageData(data);
  });
